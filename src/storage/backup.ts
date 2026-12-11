import type { Envelope, Owner } from '../domain/types';
import { SCHEMA_VERSION } from '../domain/types';
import { nowIso } from '../domain/ids';
import type { Meta, Repository, StoreName } from './repository';
import { STORES } from './repository';
import { assertFile, assertRecord, InvalidDataError } from './validate';

// Backup completo: um envelope do schema por tipo (com exclusões lógicas), mais perfil e configurações.

export const BACKUP_FORMAT = 'controle-financeiro-backup';
export interface Backup {
  format: typeof BACKUP_FORMAT;
  backup_version: 1;
  created_at: string;
  app_version: string;
  envelopes: (Envelope & Record<string, unknown>)[];
  meta: Partial<Meta>;
}

export async function makeBackup(repo: Repository, appVersion: string): Promise<Backup> {
  const profile = await repo.getMeta('profile');
  const owner: Owner = { user_id: profile?.user_id ?? 'usr_desconhecido', display_name: profile?.display_name || 'Eu' };
  const env = (kind: Envelope['kind']): Envelope => ({
    kind, schema_version: SCHEMA_VERSION, exported_at: nowIso(), owner,
    ...(profile?.household_id ? { household_id: profile.household_id } : {}),
    generator: { app: 'controle-financeiro', version: appVersion },
  });
  const [transactions, accounts, categories, invoices, budgets, plans, positions, movements] = await Promise.all(STORES.map(s => repo.all(s)));
  const calendar = await repo.getMeta('calendar');
  const envelopes: Backup['envelopes'] = [
    { ...env('accounts'), accounts },
    { ...env('categories'), categories },
    { ...env('transactions'), transactions },
    { ...env('investments'), positions, movements },
    { ...env('invoices'), invoices },
    { ...env('budgets'), budgets },
    { ...env('plans'), plans },
  ];
  if (calendar) envelopes.push({ ...env('periods'), calendar });
  const [household, others] = await Promise.all([repo.getMeta('household'), repo.getMeta('others')]);
  const meta: Partial<Meta> = { profile, settings: await repo.getMeta('settings'), ...(household ? { household } : {}), ...(others?.length ? { others } : {}) };
  return { format: BACKUP_FORMAT, backup_version: 1, created_at: nowIso(), app_version: appVersion, envelopes, meta };
}

const PROP: Record<string, [StoreName, string][]> = {
  accounts: [['accounts', 'accounts']], categories: [['categories', 'categories']], transactions: [['transactions', 'transactions']],
  investments: [['positions', 'positions'], ['movements', 'movements']], invoices: [['invoices', 'invoices']],
  budgets: [['budgets', 'budgets']], plans: [['plans', 'plans']],
};

/** Valida o backup inteiro antes de apagar qualquer coisa; só então substitui os dados do aparelho. */
export async function restoreBackup(repo: Repository, raw: unknown): Promise<{ records: number }> {
  const b = raw as Backup;
  if (!b || b.format !== BACKUP_FORMAT || !Array.isArray(b.envelopes)) throw new InvalidDataError('Este arquivo não é um backup do Controle Financeiro.');
  b.envelopes.forEach(assertFile);
  if (b.meta?.household) assertRecord('Household', b.meta.household, 'Casa');
  await repo.clearAll();
  let records = 0;
  for (const e of b.envelopes) {
    if (e.kind === 'periods') { await repo.setMeta('calendar', e.calendar as Meta['calendar']); continue; }
    for (const [store, prop] of PROP[e.kind] ?? []) {
      const recs = (e[prop] as never[]) ?? [];
      await repo.put(store, recs);
      records += recs.length;
    }
  }
  if (b.meta?.profile) await repo.setMeta('profile', b.meta.profile);
  if (b.meta?.settings) await repo.setMeta('settings', b.meta.settings);
  if (b.meta?.household) await repo.setMeta('household', b.meta.household);
  if (b.meta?.others) await repo.setMeta('others', b.meta.others);
  return { records };
}
