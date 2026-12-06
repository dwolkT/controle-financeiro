// Painel: quebra por categoria (Receitas, Despesas, Investimentos) e tendência.
import type { Calendar, Category, Id, PeriodKey, Transaction } from './types';
import { counts, flowAmount, totals } from './flows';
import { kindOf, subcategoriesOf, topCategories, type CatIndex, type CategoryKind } from './categories';
import { lastPeriods, txPeriod } from './periods';

export interface BreakdownLine {
  id: Id; name: string; color?: string;
  actual: number;          // na direção do fluxo (receita +, despesa +, investido líquido +)
  planned: number | null;  // orçamento (fase 4); null = sem orçamento
  plannedOnly: number;     // parte do realizado que ainda é previsto
  subs: BreakdownLine[];
}
export type Budgeted = (categoryId: Id, subcategoryId: Id | null) => number | null;

/** Quebra do período por categoria e subcategoria, separada por fluxo. Categorias sem valor nem orçamento ficam de fora. */
export function breakdown(txs: Transaction[], cats: Category[], idx: CatIndex, planned: Budgeted = () => null) {
  const byCat = new Map<Id, Transaction[]>();
  for (const t of txs) if (counts(t)) byCat.set(t.category_id, [...(byCat.get(t.category_id) ?? []), t]);
  const sum = (list: Transaction[]) => list.reduce((s, t) => s + flowAmount(t, idx), 0);
  const sumPlanned = (list: Transaction[]) => list.filter(t => t.status === 'planned').reduce((s, t) => s + flowAmount(t, idx), 0);
  const blocks: Record<Exclude<CategoryKind, 'transfer'>, BreakdownLine[]> = { income: [], expense: [], investment: [] };
  for (const c of topCategories(cats)) {
    const kind = kindOf(c.id, idx);
    if (kind === 'transfer') continue;
    const list = byCat.get(c.id) ?? [];
    const subs = subcategoriesOf(cats, c.id).map(s => {
      const sl = list.filter(t => t.subcategory_id === s.id);
      return { id: s.id, name: s.name, actual: sum(sl), planned: planned(c.id, s.id), plannedOnly: sumPlanned(sl), subs: [] };
    }).filter(s => s.actual !== 0 || s.planned);
    const known = new Set(subcategoriesOf(cats, c.id).map(s => s.id));
    const noSub = list.filter(t => !t.subcategory_id || !known.has(t.subcategory_id));
    if (noSub.length && subs.length) subs.push({ id: `${c.id}__sem`, name: 'Sem subcategoria', actual: sum(noSub), planned: null, plannedOnly: sumPlanned(noSub), subs: [] });
    const line: BreakdownLine = { id: c.id, name: c.name, color: c.color, actual: sum(list), planned: planned(c.id, null), plannedOnly: sumPlanned(list), subs };
    if (line.actual !== 0 || line.planned) blocks[kind].push(line);
  }
  for (const k of Object.keys(blocks) as (keyof typeof blocks)[]) blocks[k].sort((a, b) => b.actual - a.actual);
  return blocks;
}

export interface TrendPoint { key: PeriodKey; income: number; expense: number; incomePlanned: number; expensePlanned: number }

/** 6.2.6: série de tendência; a parte prevista vem separada para o gráfico desenhar tracejado. */
export function trend(txs: Transaction[], idx: CatIndex, cal: Calendar, endKey: PeriodKey, n = 12): TrendPoint[] {
  const keys = lastPeriods(endKey, n, cal);
  const byKey = new Map<PeriodKey, Transaction[]>(keys.map(k => [k, []]));
  for (const t of txs) { const k = txPeriod(t, cal); byKey.get(k)?.push(t); }
  return keys.map(k => {
    const all = totals(byKey.get(k)!, idx);
    const posted = totals(byKey.get(k)!.filter(t => t.status !== 'planned'), idx);
    return { key: k, income: posted.income, expense: posted.expense, incomePlanned: all.income, expensePlanned: all.expense };
  });
}
