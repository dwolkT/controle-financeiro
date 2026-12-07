// 6.3.5: limpeza automática de previstos ao abrir o app.
import type { Calendar, DateStr, Transaction } from './types';
import { alive } from './types';
import { periodRange, txPeriod } from './periods';
import { daysBetween } from './dates';
import { similarity } from './text';
import { PLANNED_DAYS, SIMILAR_MIN } from './dedup';

/**
 * Previstos a remover (exclusão lógica): os de período já encerrado e os que já têm um realizado equivalente
 * (mesma conta, mesmo valor, data próxima e descrição parecida). Cada realizado "cobre" no máximo um previsto.
 */
export function stalePlanned(txs: Transaction[], cal: Calendar, today: DateStr): Transaction[] {
  const live = txs.filter(alive);
  const posted = live.filter(t => t.status === 'posted');
  const used = new Set<string>();
  const out: Transaction[] = [];
  for (const p of live.filter(t => t.status === 'planned')) {
    if (periodRange(txPeriod(p, cal), cal).end < today) { out.push(p); continue; }
    const eq = posted.find(t => !used.has(t.id) && t.account_id === p.account_id && t.amount_minor === p.amount_minor
      && Math.abs(daysBetween(t.posted_date, p.posted_date)) <= PLANNED_DAYS && similarity(t.description, p.description) >= SIMILAR_MIN);
    if (eq) { used.add(eq.id); out.push(p); }
  }
  return out;
}
