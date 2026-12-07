import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IdbRepository } from '../../src/storage/repository';
import { DEFAULT_CATEGORIES, slugKey } from '../../src/domain/categories';
import { DEFAULT_CALENDAR } from '../../src/domain/periods';
import type { Category, Transaction } from '../../src/domain/types';
import { alive } from '../../src/domain/types';
import { MemoryDrive } from '../../src/sync/drive';
import { AccountLocked, adoptIdentity, pendingCount, syncOnce } from '../../src/sync/engine';
import { InvalidDataError } from '../../src/storage/validate';

let n = 0;
const OWNER = { user_id: 'usr_00000000-0000-0000-0000-0000000000aa', display_name: 'Pessoa A' };
let clock = Date.parse('2026-12-07T10:00:00Z');
const tick = () => new Date(clock += 1000).toISOString().replace(/\.\d+Z$/, 'Z');

async function device() {
  const repo = new IdbRepository(`sync-${++n}`);
  await repo.put('categories', DEFAULT_CATEGORIES);
  await repo.setMeta('calendar', DEFAULT_CALENDAR);
  await repo.setMeta('profile', OWNER);
  return repo;
}
const sync = (repo: IdbRepository, drive: MemoryDrive) => syncOnce({ repo, drive, owner: OWNER, appVersion: 'teste', now: tick });
const tx = (id: string, p: Partial<Transaction> = {}): Transaction => ({
  id, account_id: 'acc_conta001', posted_date: '2026-11-10', description: 'Mercado', amount_minor: -1000, status: 'posted',
  category_id: 'cat_sys_aliment', owner_user_id: OWNER.user_id, updated_at: tick(), ...p,
});
const cat = (id: string, name: string): Category => ({ id, key: slugKey(name), name, parent_id: null, kind: 'expense', updated_at: tick() });

describe('sincronização entre aparelhos da mesma pessoa', () => {
  it('categoria criada no desktop aparece no iPhone; categorias padrão não duplicam', async () => {
    const drive = new MemoryDrive();
    const desk = await device(), phone = await device();
    await sync(phone, drive);
    await desk.put('categories', [cat('cat_PETS0001', 'Pets')]);
    const r1 = await sync(desk, drive);
    expect(r1.sent).toBeGreaterThan(0);
    const r2 = await sync(phone, drive);
    expect(r2.received).toBe(1);
    const cats = await phone.all('categories');
    expect(cats.find(c => c.id === 'cat_PETS0001')?.name).toBe('Pets');
    expect(cats).toHaveLength(DEFAULT_CATEGORIES.length + 1);
  });

  it('mesmo lançamento editado nos dois: vence o mais recente; exclusão chega ao outro', async () => {
    const drive = new MemoryDrive();
    const a = await device(), b = await device();
    await a.put('transactions', [tx('tx_SAME0001'), tx('tx_DEL00001')]);
    await sync(a, drive); await sync(b, drive);
    await a.put('transactions', [tx('tx_SAME0001', { description: 'Editado em A' })]);
    await b.put('transactions', [tx('tx_SAME0001', { description: 'Editado em B (depois)' }), tx('tx_DEL00001', { deleted_at: tick() })]);
    await sync(a, drive); await sync(b, drive); await sync(a, drive);
    for (const r of [a, b]) {
      const all = await r.all('transactions');
      expect(all.find(t => t.id === 'tx_SAME0001')?.description).toBe('Editado em B (depois)');
      expect(alive(all.find(t => t.id === 'tx_DEL00001')!)).toBe(false);
    }
  });

  it('lançamentos ficam em um arquivo por mês civil; mudar o mês tira do arquivo antigo', async () => {
    const drive = new MemoryDrive();
    const a = await device(), b = await device();
    await a.put('transactions', [tx('tx_MOVE0001', { posted_date: '2026-01-31' }), tx('tx_STAY0001', { posted_date: '2026-01-05' })]);
    await sync(a, drive);
    expect([...drive.files.keys()].filter(k => k.startsWith('transactions/'))).toEqual(['transactions/2026-01.json']);
    await sync(b, drive);
    await b.put('transactions', [tx('tx_MOVE0001', { posted_date: '2026-02-01' })]);
    await sync(b, drive);
    const jan = JSON.parse(drive.files.get('transactions/2026-01.json')!.data).transactions.map((t: Transaction) => t.id);
    const feb = JSON.parse(drive.files.get('transactions/2026-02.json')!.data).transactions.map((t: Transaction) => t.id);
    expect(jan).toEqual(['tx_STAY0001']);
    expect(feb).toEqual(['tx_MOVE0001']);
    await sync(a, drive);
    expect((await a.all('transactions')).find(t => t.id === 'tx_MOVE0001')?.posted_date).toBe('2026-02-01');
    await sync(a, drive);   // a versão antiga não volta para janeiro
    expect(JSON.parse(drive.files.get('transactions/2026-01.json')!.data).transactions.map((t: Transaction) => t.id)).toEqual(['tx_STAY0001']);
  });

  it('outro aparelho grava no meio (412): relê, mescla e ninguém perde nada', async () => {
    const drive = new MemoryDrive();
    const a = await device(), b = await device();
    await sync(a, drive); await sync(b, drive);
    await a.put('categories', [cat('cat_AAAA0002', 'A2')]);
    // muda o arquivo remoto "por fora" entre a leitura e a gravação de A
    const orig = drive.read.bind(drive);
    let hit = false;
    drive.read = async <T,>(p: string) => {
      const r = await orig<T>(p);
      if (!hit && p === 'categories.json') {
        hit = true;
        await b.put('categories', [cat('cat_BBBB0002', 'B2')]);
        await sync(b, drive);
      }
      return r;
    };
    await sync(a, drive);
    drive.read = orig;
    const remote = JSON.parse(drive.files.get('categories.json')!.data).categories.map((c: Category) => c.id);
    expect(remote).toEqual(expect.arrayContaining(['cat_AAAA0002', 'cat_BBBB0002']));
    expect((await a.all('categories')).map(c => c.id)).toContain('cat_BBBB0002');
  });

  it('calendário: vale a alteração mais recente', async () => {
    const drive = new MemoryDrive();
    const a = await device(), b = await device();
    await sync(a, drive); await sync(b, drive);
    await a.setMeta('calendar', { rule: { start_day: 1, start_in: 'same_month' } });
    await a.setMeta('calendarStamp', tick());
    await sync(a, drive); await sync(b, drive);
    expect((await b.getMeta('calendar'))?.rule.start_day).toBe(1);
  });

  it('só envia os arquivos que mudaram', async () => {
    const drive = new MemoryDrive();
    const a = await device();
    await a.put('transactions', [tx('tx_M1000001', { posted_date: '2026-01-10' }), tx('tx_M2000001', { posted_date: '2026-02-10' })]);
    await sync(a, drive);
    expect(await pendingCount(a)).toBe(0);
    drive.writes = [];
    await a.put('transactions', [tx('tx_M2000001', { posted_date: '2026-02-10', description: 'alterado' })]);
    expect(await pendingCount(a)).toBe(1);
    await sync(a, drive);
    expect(drive.writes).toEqual(['transactions/2026-02.json']);
    drive.writes = [];
    await sync(a, drive);
    expect(drive.writes).toEqual([]);
  });

  it('edição feita no mesmo instante em que a sincronização começou ainda é enviada', async () => {
    const drive = new MemoryDrive();
    const a = await device();
    const at = '2026-12-07T12:00:00.000Z';
    await syncOnce({ repo: a, drive, owner: OWNER, appVersion: 'teste', now: () => at });
    await a.put('categories', [{ ...cat('cat_SAME0002', 'Mesmo instante'), updated_at: at }]);
    await syncOnce({ repo: a, drive, owner: OWNER, appVersion: 'teste', now: () => '2026-12-07T12:00:05.000Z' });
    expect(JSON.parse(drive.files.get('categories.json')!.data).categories.map((c: Category) => c.id)).toContain('cat_SAME0002');
  });

  it('arquivo remoto fora do padrão: para sem alterar o aparelho', async () => {
    const drive = new MemoryDrive();
    const a = await device();
    await a.put('transactions', [tx('tx_KEEP0001')]);
    await sync(a, drive);
    const f = JSON.parse(drive.files.get('transactions/2026-11.json')!.data);
    f.transactions[0].amount_minor = 'mil';
    drive.files.set('transactions/2026-11.json', { data: JSON.stringify(f), etag: '"x"' });
    await expect(sync(a, drive)).rejects.toThrow(InvalidDataError);
    expect((await a.all('transactions'))[0].amount_minor).toBe(-1000);
  });

  it('primeiro login: dono local passa a ser a conta Microsoft', async () => {
    const r = new IdbRepository(`sync-${++n}`);
    await r.setMeta('profile', { user_id: 'usr_LOCAL0001', display_name: '' });
    await r.put('accounts', [{ id: 'acc_conta001', name: 'CC', type: 'checking', owner_user_id: 'usr_LOCAL0001' }]);
    await r.put('transactions', [tx('tx_OWN00001', { owner_user_id: 'usr_LOCAL0001' })]);
    expect(await adoptIdentity(r, OWNER, tick)).toBe(true);
    expect((await r.getMeta('profile'))?.user_id).toBe(OWNER.user_id);
    expect((await r.all('accounts'))[0].owner_user_id).toBe(OWNER.user_id);
    expect((await r.all('transactions'))[0].owner_user_id).toBe(OWNER.user_id);
    expect(await adoptIdentity(r, OWNER, tick)).toBe(false);
  });

  it('trava de conta: aparelho vinculado a uma pessoa não sincroniza com a conta de outra', async () => {
    const r = new IdbRepository(`sync-${++n}`);
    await r.setMeta('profile', { user_id: 'usr_LOCAL0002', display_name: '' });
    await r.put('transactions', [tx('tx_LOCK0001', { owner_user_id: 'usr_LOCAL0002' })]);
    await adoptIdentity(r, OWNER, tick, 'pessoa.a@exemplo');
    expect((await r.getMeta('profile'))?.linked_user_id).toBe(OWNER.user_id);
    const OTHER = { user_id: 'usr_00000000-0000-0000-0000-0000000000bb', display_name: 'Pessoa B' };
    await expect(adoptIdentity(r, OTHER, tick)).rejects.toThrow(AccountLocked);
    await expect(adoptIdentity(r, OTHER, tick)).rejects.toMatchObject({ linkedName: 'pessoa.a@exemplo' });
    expect((await r.all('transactions'))[0].owner_user_id).toBe(OWNER.user_id);
    // sair e entrar de novo com a mesma conta segue normal
    expect(await adoptIdentity(r, OWNER, tick, 'pessoa.a@exemplo')).toBe(false);
    // depois de limpar o aparelho, a outra conta entra
    await r.clearAll();
    await r.setMeta('profile', { user_id: 'usr_LOCAL0003', display_name: '' });
    expect(await adoptIdentity(r, OTHER, tick)).toBe(true);
  });

  it('trava de conta: aparelho que já sincronizava antes da trava conta como vinculado', async () => {
    const drive = new MemoryDrive();
    const a = await device();
    await sync(a, drive);
    await expect(adoptIdentity(a, { user_id: 'usr_outra', display_name: 'X' }, tick)).rejects.toThrow(AccountLocked);
    expect(await adoptIdentity(a, OWNER, tick)).toBe(true);   // grava o vínculo explícito
    expect((await a.getMeta('profile'))?.linked_user_id).toBe(OWNER.user_id);
  });
});
