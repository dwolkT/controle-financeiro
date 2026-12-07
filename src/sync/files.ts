// Em que arquivo do OneDrive cada registro mora (padrão v1.1, seção de armazenamento).
import type { StoreName } from '../storage/repository';
import type { Kind } from '../domain/types';
import type { Rec } from './merge';

export interface FileSpec { path: string; kind: Kind; parts: { store: StoreName; prop: string }[] }

export const ROOT_FILES: FileSpec[] = [
  { path: 'categories.json', kind: 'categories', parts: [{ store: 'categories', prop: 'categories' }] },
  { path: 'accounts.json', kind: 'accounts', parts: [{ store: 'accounts', prop: 'accounts' }] },
  { path: 'investments.json', kind: 'investments', parts: [{ store: 'positions', prop: 'positions' }, { store: 'movements', prop: 'movements' }] },
  { path: 'invoices.json', kind: 'invoices', parts: [{ store: 'invoices', prop: 'invoices' }] },
  { path: 'budgets.json', kind: 'budgets', parts: [{ store: 'budgets', prop: 'budgets' }] },
  { path: 'plans.json', kind: 'plans', parts: [{ store: 'plans', prop: 'plans' }] },
];
export const PERIODS_FILE = 'periods.json';
export const TX_DIR = 'transactions';

/** Lançamentos: um arquivo por mês civil de posted_date. */
export const txPath = (month: string) => `${TX_DIR}/${month}.json`;
export const txSpec = (path: string): FileSpec => ({ path, kind: 'transactions', parts: [{ store: 'transactions', prop: 'transactions' }] });

export function fileOf(store: StoreName, r: Rec): string {
  if (store === 'transactions') return txPath(String(r.posted_date).slice(0, 7));
  return ROOT_FILES.find(f => f.parts.some(p => p.store === store))!.path;
}

export function specOf(path: string): FileSpec | null {
  if (path.startsWith(`${TX_DIR}/`)) return /^transactions\/\d{4}-\d{2}\.json$/.test(path) ? txSpec(path) : null;
  return ROOT_FILES.find(f => f.path === path) ?? null;
}
