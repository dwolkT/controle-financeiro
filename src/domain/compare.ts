// 6.5.1 Comparativo: período de referência contra o período anterior segundo o calendário (6.1.3).
import type { Calendar, Category, Id, PeriodKey, Transaction } from './types';
import type { CatIndex } from './categories';
import { breakdown, type Budgeted, type BreakdownLine } from './dashboard';
import { totals } from './flows';
import { previousPeriod, periodRange } from './periods';
import { filterTx } from './transactions';

export interface CompareLine { id: Id; name: string; color?: string; cur: number; prev: number; planned: number | null; variation: number; subs: CompareLine[] }
export type CompareKind = 'income' | 'expense' | 'investment';
export interface CompareBlock { kind: CompareKind; lines: CompareLine[]; cur: number; prev: number; planned: number | null; variation: number }
export interface Comparison {
  key: PeriodKey; prevKey: PeriodKey;
  range: { start: string; end: string }; prevRange: { start: string; end: string };
  blocks: CompareBlock[];
  balance: { cur: number; prev: number; planned: number | null; variation: number };
}

function merge(cur: BreakdownLine[], prev: BreakdownLine[], planned: (l: BreakdownLine) => number | null): CompareLine[] {
  const byId = new Map<Id, { c?: BreakdownLine; p?: BreakdownLine }>();
  for (const l of cur) byId.set(l.id, { c: l });
  for (const l of prev) byId.set(l.id, { ...(byId.get(l.id) ?? {}), p: l });
  const out: CompareLine[] = [];
  for (const [id, { c, p }] of byId) {
    const base = (c ?? p)!;
    const cv = c?.actual ?? 0, pv = p?.actual ?? 0;
    out.push({ id, name: base.name, color: base.color, cur: cv, prev: pv, planned: c ? c.planned : planned(base), variation: cv - pv,
      subs: merge(c?.subs ?? [], p?.subs ?? [], () => null) });
  }
  return out.sort((a, b) => Math.max(b.cur, b.prev) - Math.max(a.cur, a.prev));
}

/** Monta o Comparativo. `plan` é o orçamento do ano do período de referência (6.5.1.3). */
export function compare(txs: Transaction[], cats: Category[], idx: CatIndex, cal: Calendar, key: PeriodKey, plan: Budgeted = () => null): Comparison {
  const prevKey = previousPeriod(key, cal);
  const curTx = filterTx(txs, { period: key }, idx, cal), prevTx = filterTx(txs, { period: prevKey }, idx, cal);
  const bc = breakdown(curTx, cats, idx, plan), bp = breakdown(prevTx, cats, idx);
  const tc = totals(curTx, idx), tp = totals(prevTx, idx);
  const sumPlanned = (lines: CompareLine[]) => { const v = lines.filter(l => l.planned != null); return v.length ? v.reduce((s, l) => s + l.planned!, 0) : null; };
  const blocks: CompareBlock[] = (['income', 'expense', 'investment'] as const).map(kind => {
    const lines = merge(bc[kind], bp[kind], l => plan(l.id, null));
    const cur = kind === 'income' ? tc.income : kind === 'expense' ? tc.expense : tc.investedNet;
    const prev = kind === 'income' ? tp.income : kind === 'expense' ? tp.expense : tp.investedNet;
    return { kind, lines, cur, prev, planned: sumPlanned(lines), variation: cur - prev };
  });
  const [i, e, v] = blocks.map(b => b.planned);
  const balancePlanned = i == null && e == null && v == null ? null : (i ?? 0) - (e ?? 0) - (v ?? 0);
  return {
    key, prevKey, range: periodRange(key, cal), prevRange: periodRange(prevKey, cal), blocks,
    balance: { cur: tc.balance, prev: tp.balance, planned: balancePlanned, variation: tc.balance - tp.balance },
  };
}
