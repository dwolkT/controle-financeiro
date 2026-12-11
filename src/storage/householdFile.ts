// Arquivo da casa: o que cada pessoa entrega à outra (6.9, 11.3). Só despesas comuns, com scope household_only.
// Enquanto a pasta compartilhada do OneDrive não chega (fase 6), a troca é por arquivo.
import type { Category, Envelope, Household, Owner, Transaction } from '../domain/types';
import { SCHEMA_VERSION, alive } from '../domain/types';
import { indexCategories, isShared } from '../domain/categories';
import { assertFile, assertRecord, InvalidDataError } from './validate';

export const HOUSEHOLD_FORMAT = 'controle-financeiro-casa';
export interface HouseholdBundle { format: typeof HOUSEHOLD_FORMAT; bundle_version: 1; created_at: string; envelopes: (Envelope & Record<string, unknown>)[] }

/** 11.3: cópia "household_only": só os lançamentos comuns (visibility household) e as categorias que eles usam. */
export function makeHouseholdFile(p: { owner: Owner; household?: Household; transactions: Transaction[]; categories: Category[]; now: string; appVersion: string }): HouseholdBundle {
  const idx = indexCategories(p.categories);
  const txs = p.transactions.filter(t => alive(t) && !t.excluded && isShared(t, idx)).map(t => ({ ...t, visibility: 'household' as const }));
  const used = new Set(txs.flatMap(t => [t.category_id, t.subcategory_id ?? '']));
  const cats = p.categories.filter(c => used.has(c.id) || (c.parent_id == null && txs.some(t => idx.get(t.subcategory_id ?? '')?.parent_id === c.id)));
  const dates = txs.map(t => t.posted_date).sort();
  const env = (kind: Envelope['kind']): Envelope => ({
    kind, schema_version: SCHEMA_VERSION, exported_at: p.now, owner: p.owner, scope: 'household_only', mode: 'snapshot',
    ...(p.household ? { household_id: p.household.id } : {}), generator: { app: 'controle-financeiro', version: p.appVersion },
  });
  const envelopes: HouseholdBundle['envelopes'] = [
    { ...env('transactions'), ...(dates.length ? { range: { from: dates[0], to: dates[dates.length - 1] } } : {}), transactions: txs },
    { ...env('categories'), categories: cats },
  ];
  if (p.household) envelopes.push({ ...env('household'), household: p.household });
  return { format: HOUSEHOLD_FORMAT, bundle_version: 1, created_at: p.now, envelopes };
}

export interface ReadHousehold { owner: Owner; exported_at: string; household?: Household; transactions: Transaction[]; categories: Category[] }

/** Lê o arquivo da casa (ou um envelope de transações solto). Valida tudo antes de devolver. */
export function readHouseholdFile(raw: unknown): ReadHousehold {
  const b = raw as HouseholdBundle & Envelope & Record<string, unknown>;
  const envs = b?.format === HOUSEHOLD_FORMAT && Array.isArray(b.envelopes) ? b.envelopes : b?.kind === 'transactions' ? [b] : null;
  if (!envs) throw new InvalidDataError('Este arquivo não é um arquivo da casa do Controle Financeiro.');
  envs.forEach(assertFile);
  const txEnv = envs.find(e => e.kind === 'transactions');
  if (!txEnv) throw new InvalidDataError('O arquivo não tem lançamentos.');
  const owner = txEnv.owner;
  if (envs.some(e => e.owner.user_id !== owner.user_id)) throw new InvalidDataError('O arquivo mistura dados de pessoas diferentes.');
  const hh = envs.find(e => e.kind === 'household')?.household as Household | undefined;
  if (hh) assertRecord('Household', hh, 'Casa');
  // 6.9.3: só entra o que é da casa (arquivo household_only inteiro, ou registros household)
  const whole = txEnv.scope === 'household_only';
  const transactions = (txEnv.transactions as Transaction[]).filter(t => whole || t.visibility === 'household');
  const categories = (envs.find(e => e.kind === 'categories')?.categories as Category[] | undefined) ?? [];
  return { owner, exported_at: txEnv.exported_at, household: hh, transactions, categories };
}
