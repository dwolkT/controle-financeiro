// 6.6 Orçamento anual: valor mensal por categoria ou subcategoria, exceções por mês e "Repetir ano anterior".
// Decisão 15.3: ano sem orçamento fica "sem orçamento" (nada de usar outro ano automaticamente).
import type { Budget, BudgetLine, Calendar, Id, PeriodKey, Timestamp, Transaction } from './types';
import { alive } from './types';
import { newId } from './ids';
import { kindOf, type CatIndex } from './categories';
import { flowAmount, counts } from './flows';
import { lastPeriods, previousPeriod, txPeriod } from './periods';
import type { Budgeted } from './dashboard';

/** 6.6.4: o orçamento que vale para o ano (o ativo; sem ativo, nenhum). */
export const budgetFor = (budgets: Budget[], year: number) =>
  budgets.find(b => alive(b) && b.year === year && b.status === 'active');

const monthOf = (key: PeriodKey) => key.slice(5, 7);
const sameLine = (l: BudgetLine, cat: Id, sub: Id | null) => l.category_id === cat && (l.subcategory_id ?? null) === sub;

/** Valor de uma linha no mês-base (exceção do mês ou o valor mensal). */
export const lineValue = (l: BudgetLine, month: string) => l.month_overrides?.[month] ?? l.monthly_minor;

export const findLine = (b: Budget | undefined, cat: Id, sub: Id | null) => b?.lines.find(l => sameLine(l, cat, sub));

/**
 * Planejado do período, por categoria ou subcategoria. Categoria = a própria linha + as das subcategorias.
 * null = nada orçado (ou ano sem orçamento).
 */
export function budgeted(b: Budget | undefined, key: PeriodKey): Budgeted {
  if (!b) return () => null;
  const m = monthOf(key);
  return (cat, sub) => {
    const lines = b.lines.filter(l => l.category_id === cat && (sub == null || (l.subcategory_id ?? null) === sub));
    return lines.length ? lines.reduce((s, l) => s + lineValue(l, m), 0) : null;
  };
}

export interface PlannedTotals { income: number; expense: number; investment: number; balance: number }

/** Totais planejados do mês-base (o Planejamento e os KPIs do Painel). */
export function plannedTotals(b: Budget | undefined, key: PeriodKey | null, idx: CatIndex): PlannedTotals | null {
  if (!b) return null;
  const t = { income: 0, expense: 0, investment: 0, balance: 0 };
  for (const l of b.lines) {
    const v = key ? lineValue(l, monthOf(key)) : l.monthly_minor;
    const k = kindOf(l.category_id, idx);
    if (k === 'income') t.income += v; else if (k === 'expense') t.expense += v; else if (k === 'investment') t.investment += v;
  }
  t.balance = t.income - t.expense - t.investment;
  return t;
}

/** Orçamento vazio para o ano (atalho "Começar do zero"). */
export const emptyBudget = (year: number, now: Timestamp): Budget =>
  ({ id: newId('bud'), year, status: 'active', lines: [], created_at: now, updated_at: now });

const scale = (v: number, pct: number) => Math.max(0, Math.round(v * (1 + pct / 100)));

/** 6.6.2: "Repetir o ano anterior" (ou qualquer ano) com reajuste percentual; registra derived_from. */
export function repeatBudget(src: Budget, year: number, pct: number, now: Timestamp): Budget {
  const lines = src.lines.map(l => {
    const o = l.month_overrides && Object.fromEntries(Object.entries(l.month_overrides).map(([m, v]) => [m, scale(v, pct)]));
    return { ...l, monthly_minor: scale(l.monthly_minor, pct), ...(o && Object.keys(o).length ? { month_overrides: o } : {}) };
  });
  return { id: newId('bud'), year, status: 'active', lines, derived_from: { budget_id: src.id, year: src.year, adjustment_pct: pct }, created_at: now, updated_at: now };
}

/** Grava o valor mensal de uma linha. 0 sem exceções remove a linha (a chave categoria+subcategoria não repete). */
export function setLine(b: Budget, cat: Id, sub: Id | null, monthly: number, now: Timestamp, overrides?: Record<string, number> | null): Budget {
  const cur = findLine(b, cat, sub);
  const ov = overrides === undefined ? cur?.month_overrides : overrides ?? undefined;
  const others = b.lines.filter(l => !sameLine(l, cat, sub));
  const keep = monthly > 0 || (ov && Object.keys(ov).length > 0);
  const line: BudgetLine = { ...(cur ?? {}), category_id: cat, ...(sub ? { subcategory_id: sub } : {}), monthly_minor: Math.max(0, Math.round(monthly)) };
  if (!sub) delete line.subcategory_id;
  if (ov && Object.keys(ov).length) line.month_overrides = ov; else delete line.month_overrides;
  return { ...b, lines: keep ? [...others, line] : others, updated_at: now };
}

/** Média mensal realizada nos `n` períodos completos antes de `key`, por categoria e subcategoria (base para planejar). */
export function historyAverage(txs: Transaction[], idx: CatIndex, cal: Calendar, key: PeriodKey, n = 12): Map<string, number> {
  const keys = new Set(lastPeriods(previousPeriod(key, cal), n, cal));
  const sum = new Map<string, number>();
  for (const t of txs) {
    if (!counts(t) || t.status === 'planned' || !keys.has(txPeriod(t, cal))) continue;
    const v = flowAmount(t, idx);
    sum.set(t.category_id, (sum.get(t.category_id) ?? 0) + v);
    if (t.subcategory_id) sum.set(`${t.category_id}/${t.subcategory_id}`, (sum.get(`${t.category_id}/${t.subcategory_id}`) ?? 0) + v);
  }
  const avg = new Map<string, number>();
  for (const [k, v] of sum) avg.set(k, Math.round(v / n));
  return avg;
}
