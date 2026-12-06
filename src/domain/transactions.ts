// Lançamentos: filtros, ordenação, edição e ações em lote. Funções puras que devolvem os registros alterados.
import type { Calendar, Id, PeriodKey, Timestamp, Transaction } from './types';
import { alive } from './types';
import { isShared, kindOf, type CatIndex } from './categories';
import { txPeriod } from './periods';

export interface TxFilter {
  period?: PeriodKey;
  search?: string;
  categoryId?: Id;
  accountId?: Id;
  onlyShared?: boolean;
}

/** Texto para busca e comparação: minúsculo, sem acento. */
export const normText = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function filterTx(txs: Transaction[], f: TxFilter, idx: CatIndex, cal: Calendar): Transaction[] {
  const q = f.search ? normText(f.search) : '';
  return txs.filter(t =>
    alive(t)
    && (!f.period || txPeriod(t, cal) === f.period)
    && (!f.categoryId || t.category_id === f.categoryId || t.subcategory_id === f.categoryId)
    && (!f.accountId || t.account_id === f.accountId)
    && (!f.onlyShared || isShared(t, idx))
    && (!q || normText(t.description).includes(q)));
}

export type SortKey = 'date' | 'amount' | 'description' | 'category';
export function sortTx(txs: Transaction[], key: SortKey, dir: 'asc' | 'desc', idx: CatIndex): Transaction[] {
  const name = (t: Transaction) => idx.get(t.category_id)?.name ?? '';
  const cmp: Record<SortKey, (a: Transaction, b: Transaction) => number> = {
    date: (a, b) => a.posted_date.localeCompare(b.posted_date),
    amount: (a, b) => a.amount_minor - b.amount_minor,
    description: (a, b) => a.description.localeCompare(b.description, 'pt-BR'),
    category: (a, b) => name(a).localeCompare(name(b), 'pt-BR'),
  };
  const s = dir === 'asc' ? 1 : -1;
  // desempate estável pelo id para a ordem não "pular" entre renderizações
  return [...txs].sort((a, b) => s * cmp[key](a, b) || a.id.localeCompare(b.id));
}

const touch = (t: Transaction, now: Timestamp): Transaction => ({ ...t, updated_at: now });

/** Edição de categoria na linha. Caso de ouro 7: cada lançamento é identificado só pelo seu id estável. */
export function setCategory(t: Transaction, categoryId: Id, subcategoryId: Id | null, idx: CatIndex, now: Timestamp): Transaction {
  const sub = subcategoryId && idx.get(subcategoryId)?.parent_id === categoryId ? subcategoryId : null;
  const out = touch({ ...t, category_id: categoryId, subcategory_id: sub }, now);
  if (!sub) delete out.subcategory_id;
  return out;
}

const pick = (txs: Transaction[], ids: Set<Id>) => txs.filter(t => ids.has(t.id) && alive(t));

/** Lote: mover para outra conta. */
export const bulkMove = (txs: Transaction[], ids: Set<Id>, accountId: Id, now: Timestamp) =>
  pick(txs, ids).filter(t => t.account_id !== accountId).map(t => touch({ ...t, account_id: accountId }, now));

/** Lote: excluir (exclusão lógica, para a exclusão chegar a outros aparelhos). */
export const bulkDelete = (txs: Transaction[], ids: Set<Id>, now: Timestamp) =>
  pick(txs, ids).map(t => touch({ ...t, deleted_at: now }, now));

/** Lote: marcar/desmarcar despesa comum (marcação manual prevalece sobre a regra, 6.7.1). */
export const bulkShared = (txs: Transaction[], ids: Set<Id>, value: boolean, now: Timestamp) =>
  pick(txs, ids).map(t => touch({ ...t, shared: { ...(t.shared ?? {}), is_shared: value, source: 'manual' } }, now));

/** Desfaz uma exclusão lógica. */
export const undelete = (t: Transaction, now: Timestamp): Transaction => {
  const out = touch({ ...t }, now);
  delete out.deleted_at;
  return out;
};

/** Sinal do valor conforme o fluxo da categoria, para o formulário (o usuário digita o valor em módulo). */
export function signedAmount(abs: number, direction: 'out' | 'in') { return direction === 'out' ? -Math.abs(abs) : Math.abs(abs); }
export const defaultDirection = (categoryId: Id, idx: CatIndex): 'out' | 'in' => (kindOf(categoryId, idx) === 'income' ? 'in' : 'out');
