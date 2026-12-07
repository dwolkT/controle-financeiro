// 6.3: duplicidade e previsto. Cada lançamento existente casa com no máximo uma linha importada (contagem):
// linhas idênticas legítimas no mesmo extrato (3× "DDA PAG TIT -155,00") não se fundem, e reimportar dá zero novos.
import type { DateStr, Id, Transaction } from './types';
import { alive } from './types';
import { daysBetween } from './dates';
import { normDesc, similarity } from './text';

export type MatchKind = 'equal' | 'similar' | 'planned';
export interface Match { kind: MatchKind; tx: Transaction }
export interface Candidate { date: DateStr; description: string; amount_minor: number; installment?: { number: number; total: number }; planned?: boolean }

export const SIMILAR_MIN = 0.72;
export const SIMILAR_DAYS = 3;
export const PLANNED_DAYS = 10;

const sameInstallment = (a?: Candidate['installment'], b?: Transaction['installment']) => !a || !b || (a.number === b.number && a.total === b.total);

/** Classifica cada linha contra os lançamentos da mesma conta. Ordem: igual, previsto correspondente, parecido. */
export function matchLines(lines: Candidate[], existing: Transaction[], accountId: Id): (Match | null)[] {
  const pool = existing.filter(t => alive(t) && t.account_id === accountId);
  const byAmount = new Map<number, Transaction[]>();
  for (const t of pool) { if (!byAmount.has(t.amount_minor)) byAmount.set(t.amount_minor, []); byAmount.get(t.amount_minor)!.push(t); }
  const used = new Set<Id>();
  const res: (Match | null)[] = lines.map(() => null);
  const pass = (test: (l: Candidate, t: Transaction) => MatchKind | null) => lines.forEach((l, i) => {
    if (res[i]) return;
    for (const t of byAmount.get(l.amount_minor) ?? []) {
      if (used.has(t.id)) continue;
      const k = test(l, t);
      if (k) { used.add(t.id); res[i] = { kind: k, tx: t }; return; }
    }
  });
  const nd = new Map<string, string>();
  const n = (s: string) => { let v = nd.get(s); if (v === undefined) { v = normDesc(s); nd.set(s, v); } return v; };
  // 1) igual: data, descrição normalizada e valor (previsto igual a linha realizada = promove)
  pass((l, t) => t.posted_date === l.date && n(t.description) === n(l.description) && sameInstallment(l.installment, t.installment) ? (t.status === 'planned' && !l.planned ? 'planned' : 'equal') : null);
  // 2) previsto correspondente: mesmo valor, perto da data e descrição parecida
  pass((l, t) => t.status === 'planned' && !l.planned && Math.abs(daysBetween(t.posted_date, l.date)) <= PLANNED_DAYS && sameInstallment(l.installment, t.installment) && similarity(t.description, l.description) >= SIMILAR_MIN ? 'planned' : null);
  // 3) parecido: mesmo valor, ±3 dias e alta similaridade (linha futura parecida com previsto também é repetição)
  pass((l, t) => (t.status === 'posted' || l.planned) && Math.abs(daysBetween(t.posted_date, l.date)) <= SIMILAR_DAYS && sameInstallment(l.installment, t.installment) && similarity(t.description, l.description) >= SIMILAR_MIN ? 'similar' : null);
  return res;
}

/** 6.3.3: a linha importada promove o previsto (mesmo id), atualizando data, descrição e valor. */
export function promote(t: Transaction, l: Candidate & { purchase_date?: DateStr; description_raw?: string }, now: string): Transaction {
  const out: Transaction = { ...t, status: 'posted', posted_date: l.date, description: l.description, amount_minor: l.amount_minor, updated_at: now };
  if (l.purchase_date) out.purchase_date = l.purchase_date;
  if (l.description_raw) out.description_raw = l.description_raw;
  return out;
}
