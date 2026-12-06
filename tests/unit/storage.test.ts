import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { IdbRepository, STORES, StorageError, withRetry } from '../../src/storage/repository';
import { makeBackup, restoreBackup } from '../../src/storage/backup';
import { InvalidDataError } from '../../src/storage/validate';
import { DEFAULT_CATEGORIES } from '../../src/domain/categories';
import { DEFAULT_CALENDAR } from '../../src/domain/periods';
import type { Transaction } from '../../src/domain/types';

let dbn = 0;
const repo = () => new IdbRepository(`teste-${++dbn}`);
const tx = (id: string, p: Partial<Transaction> = {}): Transaction => ({
  id, account_id: 'acc_itaucc01', posted_date: '2026-11-10', description: 'Mercado', amount_minor: -1000, status: 'posted', category_id: 'cat_sys_aliment', ...p,
});

describe('Repository (IndexedDB)', () => {
  it('grava e lê por id; dois lançamentos com o mesmo conteúdo continuam distintos (caso de ouro 7)', async () => {
    const r = repo();
    await r.put('transactions', [tx('tx_AAAA0001'), tx('tx_AAAA0002')]);
    await r.put('transactions', [{ ...tx('tx_AAAA0001'), category_id: 'cat_sys_casa' }]);
    await r.put('transactions', [{ ...tx('tx_AAAA0002'), category_id: 'cat_sys_lazer' }]);
    const all = await r.all('transactions');
    expect(all.map(t => [t.id, t.category_id])).toEqual([['tx_AAAA0001', 'cat_sys_casa'], ['tx_AAAA0002', 'cat_sys_lazer']]);
  });

  it('registro fora do schema não é gravado (e nada do lote entra)', async () => {
    const r = repo();
    await expect(r.put('transactions', [tx('tx_BOM00001'), tx('sem-prefixo')])).rejects.toThrow(InvalidDataError);
    await expect(r.put('transactions', [tx('tx_BOM00002', { amount_minor: 10.5 })])).rejects.toThrow(/amount_minor/);
    expect(await r.all('transactions')).toEqual([]);
    await expect(r.setMeta('calendar', { rule: { start_day: 40, start_in: 'previous_month' } })).rejects.toThrow(InvalidDataError);
  });

  it('retentativa: até 3 vezes com espera crescente, depois avisa', async () => {
    const sleeps: number[] = [];
    const sleep = async (ms: number) => { sleeps.push(ms); };
    let n = 0;
    expect(await withRetry(async () => { if (++n < 3) throw new Error('ocupado'); return 'ok'; }, 3, 100, sleep)).toBe('ok');
    expect(sleeps).toEqual([100, 300]);
    const fail = vi.fn(async () => { throw new Error('QuotaExceeded'); });
    await expect(withRetry(fail, 3, 1, sleep)).rejects.toThrow(StorageError);
    expect(fail).toHaveBeenCalledTimes(3);
  });
});

describe('backup', () => {
  it('backup → limpar → restaurar devolve exatamente o mesmo estado (caso de ouro 13)', async () => {
    const r = repo();
    await r.put('categories', DEFAULT_CATEGORIES);
    await r.put('accounts', [{ id: 'acc_itaucc01', name: 'Itaú CC', type: 'checking', owner_user_id: 'usr_LOCAL0001' },
      { id: 'acc_latam001', name: 'Itaú Latam', type: 'credit_card', owner_user_id: 'usr_LOCAL0001', credit_card: { closing_day: 28, due_day: 6, settlement_account_id: 'acc_itaucc01' } }]);
    await r.put('transactions', [tx('tx_CCCC0001'), tx('tx_CCCC0002', { deleted_at: '2026-12-01T10:00:00Z', status: 'planned' })]);
    await r.setMeta('calendar', { ...DEFAULT_CALENDAR, overrides: [{ key: '2026-12', start: '2026-11-27', end: '2026-12-29' }] });
    await r.setMeta('profile', { user_id: 'usr_LOCAL0001', display_name: 'Pessoa A' });
    const snapshot = async () => ({ ...Object.fromEntries(await Promise.all(STORES.map(async s => [s, await r.all(s)]))),
      cal: await r.getMeta('calendar'), profile: await r.getMeta('profile') });
    const before = await snapshot();
    const b = JSON.parse(JSON.stringify(await makeBackup(r, 'teste')));
    await r.clearAll();
    expect((await snapshot()).transactions).toEqual([]);
    const res = await restoreBackup(r, b);
    expect(res.records).toBe(DEFAULT_CATEGORIES.length + 4);
    expect(await snapshot()).toEqual(before);
  });

  it('backup inválido é recusado antes de apagar qualquer coisa', async () => {
    const r = repo();
    await r.put('transactions', [tx('tx_DDDD0001')]);
    const b = JSON.parse(JSON.stringify(await makeBackup(r, 'teste')));
    b.envelopes[2].transactions[0].amount_minor = 'mil';
    await expect(restoreBackup(r, b)).rejects.toThrow(InvalidDataError);
    await expect(restoreBackup(r, { foo: 1 })).rejects.toThrow(/não é um backup/);
    expect(await r.all('transactions')).toHaveLength(1);
  });
});
