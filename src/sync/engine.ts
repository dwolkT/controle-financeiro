// Motor de sincronização entre os aparelhos da mesma pessoa (pasta do app no OneDrive dela).
// Local-first: o aparelho continua funcionando sem rede; aqui só se troca o que mudou.
import type { Calendar, Envelope, Owner } from '../domain/types';
import { SCHEMA_VERSION } from '../domain/types';
import { nowIso } from '../domain/ids';
import type { Repository, StoreName, SyncMeta } from '../storage/repository';
import { STORES } from '../storage/repository';
import { assertFile, InvalidDataError } from '../storage/validate';
import { ConflictError, type Drive, type Stored } from './drive';
import { renameUser } from '../domain/common';
import { canonical, newer, sameRecs, ts, type Rec } from './merge';
import { fileOf, PERIODS_FILE, specOf, TX_DIR, type FileSpec } from './files';

export const EPOCH = '1970-01-01T00:00:00Z';
export interface SyncResult { received: number; sent: number; files: number }
export interface SyncDeps { repo: Repository; drive: Drive; owner: Owner; appVersion: string; now?: () => string }

const emptyMeta = (): SyncMeta => ({ etags: {}, fileOf: {} });

/** Quantos registros locais mudaram desde a última sincronização (para o aviso "N pendentes"). */
export async function pendingCount(repo: Repository): Promise<number> {
  const meta = (await repo.getMeta('sync')) ?? emptyMeta();
  const since = meta.lastSyncAt;
  let n = 0;
  for (const s of STORES) for (const r of await repo.all(s) as unknown as Rec[]) if (!since || ts(r.updated_at) > ts(since)) n++;
  const stamp = (await repo.getMeta('calendarStamp')) ?? EPOCH;
  if (!since || ts(stamp) > ts(since)) n++;
  return n;
}

export async function syncOnce(d: SyncDeps): Promise<SyncResult> {
  const now = d.now ?? nowIso;
  const start = now();
  const meta: SyncMeta = structuredClone((await d.repo.getMeta('sync')) ?? emptyMeta());
  const since = meta.lastSyncAt;
  const dirty = (r: Rec) => !since || ts(r.updated_at) >= ts(since);

  // registros locais (inclusive excluídos logicamente), indexados por id
  const local = new Map<StoreName, Map<string, Rec>>();
  for (const s of STORES) local.set(s, new Map((await d.repo.all(s) as unknown as Rec[]).map(r => [r.id, r])));

  // o que mudou no OneDrive (pelos eTags) e o que mudou aqui
  const [rootList, txList] = await Promise.all([d.drive.list(''), d.drive.list(TX_DIR)]);
  const remoteEtags: Record<string, string> = { ...rootList };
  for (const [n, e] of Object.entries(txList)) remoteEtags[`${TX_DIR}/${n}`] = e;
  const todo = new Set<string>();
  for (const [p, e] of Object.entries(remoteEtags)) if ((p === PERIODS_FILE || specOf(p)) && meta.etags[p] !== e) todo.add(p);
  for (const [store, recs] of local) for (const r of recs.values()) if (dirty(r)) {
    todo.add(fileOf(store, r));
    if (store === 'transactions' && meta.fileOf[r.id]) todo.add(meta.fileOf[r.id]);   // saiu de um mês para outro
  }
  const stamp = (await d.repo.getMeta('calendarStamp')) ?? EPOCH;
  if (!since || ts(stamp) >= ts(since)) todo.add(PERIODS_FILE);

  const res: SyncResult = { received: 0, sent: 0, files: 0 };
  const envelope = (kind: Envelope['kind'], exportedAt = now()): Envelope => ({
    kind, schema_version: SCHEMA_VERSION, exported_at: exportedAt, owner: d.owner,
    generator: { app: 'controle-financeiro', version: d.appVersion },
  });

  // 1) lê todos os arquivos que mudaram (validados); 2) mescla por registro entre TODOS eles e o local
  //    (um lançamento que mudou de mês aparece em dois arquivos: vale a versão mais nova);
  // 3) grava localmente o que veio de fora; 4) grava no OneDrive os arquivos cujo conteúdo mudou.
  const paths = [...todo].filter(p => p !== PERIODS_FILE)
    .sort((a, b) => Number(a.startsWith(TX_DIR)) - Number(b.startsWith(TX_DIR)) || a.localeCompare(b));
  const remote = new Map<string, Stored<Record<string, unknown>> | null>();
  for (const p of paths) remote.set(p, p in remoteEtags ? await readValid(specOf(p)!) : null);   // não existe no OneDrive: nem tenta ler
  const received = new Map<StoreName, Map<string, Rec>>();
  const absorb = (spec: FileSpec, data?: Record<string, unknown>) => {
    for (const { store, prop } of spec.parts) for (const r of (data?.[prop] as Rec[] | undefined) ?? []) {
      const l = local.get(store)!.get(r.id);
      if (!l || newer(r, l)) {
        local.get(store)!.set(r.id, r);
        if (!l || canonical(l) !== canonical(r)) { if (!received.has(store)) received.set(store, new Map()); received.get(store)!.set(r.id, r); }
      }
    }
  };
  for (const p of paths) absorb(specOf(p)!, remote.get(p)?.data);
  for (const [store, recs] of received) {
    await d.repo.put(store, [...recs.values()] as never[]);
    res.received += recs.size;
  }

  const byFile = new Map<string, Map<StoreName, Rec[]>>();
  for (const [store, recs] of local) for (const r of recs.values()) {
    const f = fileOf(store, r);
    if (!todo.has(f)) continue;
    if (!byFile.has(f)) byFile.set(f, new Map());
    const m = byFile.get(f)!;
    m.set(store, [...(m.get(store) ?? []), r]);
  }
  for (const p of paths) {
    const spec = specOf(p)!;
    for (let attempt = 0; ; attempt++) {
      const cur = remote.get(p) ?? null;
      const out: Record<string, Rec[]> = {};
      let changed = false;
      for (const { store, prop } of spec.parts) {
        out[prop] = [...(byFile.get(p)?.get(store) ?? [])].sort((a, b) => a.id.localeCompare(b.id));
        if (!sameRecs(out[prop], (cur?.data[prop] as Rec[] | undefined) ?? [])) changed = true;
      }
      const count = Object.values(out).reduce((n, l) => n + l.length, 0);
      let etag = cur?.etag ?? '';
      try {
        if (changed && (cur || count)) {
          const file = { ...envelope(spec.kind), ...out };
          assertFile(file);
          etag = await d.drive.write(p, file, cur?.etag ?? null);
          res.sent += countDiff(out, cur?.data);
          res.files++;
        }
      } catch (e) {
        if (!(e instanceof ConflictError) || attempt >= 2) throw e;
        // outro aparelho gravou no meio: relê, absorve o que for mais novo e recalcula este arquivo
        const again = await readValid(spec);
        remote.set(p, again);
        const before = new Map([...received].map(([s, m]) => [s, new Set(m.keys())]));
        absorb(spec, again?.data);
        for (const [store, recs] of received) {
          const fresh = [...recs.values()].filter(r => !before.get(store)?.has(r.id));
          if (fresh.length) { await d.repo.put(store, fresh as never[]); res.received += fresh.length; }
        }
        for (const { store } of spec.parts) {
          const m = byFile.get(p) ?? new Map<StoreName, Rec[]>();
          m.set(store, [...local.get(store)!.values()].filter(r => fileOf(store, r) === p));
          byFile.set(p, m);
        }
        continue;
      }
      if (etag) meta.etags[p] = etag;
      if (spec.kind === 'transactions') {
        for (const [id, f] of Object.entries(meta.fileOf)) if (f === p) delete meta.fileOf[id];
        for (const r of out.transactions) meta.fileOf[r.id] = p;
      }
      break;
    }
  }
  if (todo.has(PERIODS_FILE)) {
    for (let attempt = 0; ; attempt++) {
      try { await syncCalendar(attempt > 0); break; } catch (e) { if (!(e instanceof ConflictError) || attempt >= 2) throw e; }
    }
  }
  meta.lastSyncAt = start;
  await d.repo.setMeta('sync', meta);
  return res;

  async function readValid(spec: FileSpec) {
    const r = await d.drive.read<Record<string, unknown>>(spec.path);
    if (!r) return null;
    try { assertFile(r.data); } catch (e) {
      throw new InvalidDataError(`O arquivo ${spec.path} no OneDrive está fora do padrão; a sincronização parou sem alterar este aparelho. ${(e as Error).message}`);
    }
    if (r.data.kind !== spec.kind) throw new InvalidDataError(`O arquivo ${spec.path} no OneDrive não é do tipo esperado.`);
    return r;
  }

  async function syncCalendar(fresh = false) {
    const remote = PERIODS_FILE in remoteEtags || fresh ? await d.drive.read<Envelope & { calendar: Calendar }>(PERIODS_FILE) : null;
    if (remote) assertFile(remote.data);
    const localCal = await d.repo.getMeta('calendar');
    const localStamp = (await d.repo.getMeta('calendarStamp')) ?? EPOCH;
    const remoteStamp = remote?.data.exported_at ?? '';
    let etag = remote?.etag ?? '';
    if (remote && (ts(remoteStamp) > ts(localStamp) || (remoteStamp === localStamp && canonical(remote.data.calendar) > canonical(localCal)))) {
      if (canonical(remote.data.calendar) !== canonical(localCal)) res.received++;
      await d.repo.setMeta('calendar', remote.data.calendar);
      await d.repo.setMeta('calendarStamp', remoteStamp);
    } else if (localCal && (!remote || canonical(remote.data.calendar) !== canonical(localCal) || remoteStamp !== localStamp)) {
      const file = { ...envelope('periods', localStamp), calendar: localCal };
      assertFile(file);
      etag = await d.drive.write(PERIODS_FILE, file, remote?.etag ?? null);
      res.sent++; res.files++;
    }
    if (etag) meta.etags[PERIODS_FILE] = etag;
  }
}

function countDiff(out: Record<string, Rec[]>, remote?: Record<string, unknown>): number {
  let n = 0;
  for (const [prop, recs] of Object.entries(out)) {
    const before = new Map(((remote?.[prop] as Rec[] | undefined) ?? []).map(r => [r.id, canonical(r)]));
    for (const r of recs) if (before.get(r.id) !== canonical(r)) n++;
  }
  return n;
}

/** Outra conta tentou entrar num aparelho vinculado a alguém: nada é sincronizado. */
export class AccountLocked extends Error {
  constructor(readonly linkedName: string) { super(`Este aparelho tem dados de ${linkedName}.`); }
}

/** A conta a que o aparelho está vinculado. Aparelhos que já sincronizaram antes da trava contam como vinculados ao perfil. */
export async function linkedAccount(repo: Repository): Promise<{ user_id: string; name: string } | null> {
  const prof = await repo.getMeta('profile');
  if (prof?.linked_user_id) return { user_id: prof.linked_user_id, name: prof.linked_name || prof.display_name || prof.linked_user_id };
  if (prof && (await repo.getMeta('sync'))?.lastSyncAt) return { user_id: prof.user_id, name: prof.display_name || prof.user_id };
  return null;
}

/** Primeiro login: o perfil local passa a ser o da conta Microsoft (usr_ + oid), e os registros do
 *  dono antigo passam para o novo id, para todos os aparelhos convergirem no mesmo dono.
 *  O aparelho fica vinculado a essa conta: outra conta só entra depois de limpar os dados (AccountLocked). */
export async function adoptIdentity(repo: Repository, owner: Owner, now = nowIso, username = owner.display_name): Promise<boolean> {
  const link = await linkedAccount(repo);
  if (link && link.user_id !== owner.user_id) throw new AccountLocked(link.name);
  const prof = await repo.getMeta('profile');
  if (prof?.user_id === owner.user_id && prof.linked_user_id === owner.user_id) return false;
  const old = prof?.user_id;
  await repo.setMeta('profile', {
    ...(prof ?? {}), user_id: owner.user_id, display_name: prof?.display_name || owner.display_name,
    linked_user_id: owner.user_id, linked_name: username,
  });
  if (!old || old === owner.user_id) return true;
  const t = now();
  for (const s of ['accounts', 'transactions'] as const) {
    const recs = (await repo.all(s)).filter(r => r.owner_user_id === old).map(r => ({ ...r, owner_user_id: owner.user_id, updated_at: t }));
    if (recs.length) await repo.put(s, recs as never[]);
  }
  // a casa e os planos guardam o id da pessoa: acompanham a troca
  const moved = renameUser(await repo.getMeta('household'), await repo.all('plans'), old, owner.user_id, t);
  if (moved.household) await repo.setMeta('household', moved.household);
  if (moved.plans.length) await repo.put('plans', moved.plans);
  return true;
}
