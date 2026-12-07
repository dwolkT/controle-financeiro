// Regras determinísticas da importação (seções 6.3 e 6.4). Tudo puro e testável; nada disso é da IA.
import type { DateStr } from './types';
import { addMonths, daysBetween, fmtDateBr } from './dates';
import { normDesc } from './text';

export interface Line {
  date: DateStr;
  purchase_date?: DateStr;
  description: string;
  description_raw: string;
  amount_minor: number;
  installment?: { number: number; total: number };
  excluded?: boolean;
  /** Linha marcada como par de devolução (ex.: DEV PAG BOL + PAG BOLETO no mesmo dia). */
  refund?: boolean;
  /** Parcela de uma próxima fatura: entra como previsto, no próximo vencimento, fora do total desta fatura. */
  future?: boolean;
  issuerCategory?: string;
  source: string;
}

/** 6.4.3: pagamento da fatura dentro do próprio extrato do cartão (existe uma vez só, na conta corrente). */
const PAYMENT = /pagamento\s+(efetuado|recebido)|pgto\.?\s*(de\s+)?fatura|pagto\.?\s*(de\s+)?fatura|pagamento\s+(de\s+)?fatura|pagamento\s+d[eé]bito\s+autom/i;
export function isCardPayment(desc: string, aliases: string[] = []): boolean {
  if (PAYMENT.test(desc.normalize('NFC'))) return true;
  const n = normDesc(desc);
  return aliases.some(a => normDesc(a) && n === normDesc(a));
}

/** 6.4.6: "(parcela 03/10)" na descrição. */
export const withInstallment = (desc: string, i?: { number: number; total: number }) =>
  !i || /\(parcela /i.test(desc) ? desc : `${desc} (parcela ${String(i.number).padStart(2, '0')}/${String(i.total).padStart(2, '0')})`;

export interface CardResult { lines: Line[]; ignored: Line[]; total_minor: number }
/**
 * Fatura de cartão:
 *  - 6.4.3 ignora "Pagamento Efetuado" e equivalentes;
 *  - 6.4.2 compra vem positiva no extrato e vira lançamento negativo; crédito (estorno) vira positivo;
 *  - total da fatura = compras − créditos (positivo);
 *  - 6.4.4 linha com data impressa mais de 40 dias antes do vencimento usa o vencimento, guarda purchase_date e "(orig. dd/mm/aaaa)";
 *  - 6.3.1 parcela de próxima fatura: mesma regra, mas sobre o próximo vencimento (vencimento + 1 mês), e fora do total.
 */
export function applyCardRules(lines: Line[], due: DateStr | null, aliases: string[] = []): CardResult {
  const out: Line[] = [], ignored: Line[] = [];
  let total = 0;
  for (const l of lines) {
    if (isCardPayment(l.description, aliases)) { ignored.push(l); continue; }
    if (!l.future) total += l.amount_minor;
    let { date, description } = l;
    let purchase_date = l.purchase_date;
    const charge = l.future && due ? addMonths(due, 1) : due;
    if (charge && daysBetween(date, charge) > 40) {
      purchase_date = date;
      if (!/\(orig\./i.test(description)) description = `${description} (orig. ${fmtDateBr(date)})`;
      date = charge;
    } else if (l.future && charge) { purchase_date = date; date = charge; }
    out.push({ ...l, date, description, ...(purchase_date ? { purchase_date } : {}), amount_minor: -l.amount_minor });
  }
  return { lines: out, ignored, total_minor: total };
}

/** Data e hora da exportação no nome do arquivo do Itaú ("Extrato_Conta_Corrente-010820261221.txt" → 2026-08-01). */
export function exportDateFromName(name: string): DateStr | null {
  const m = name.match(/-(\d{2})(\d{2})(\d{4})(\d{2})(\d{2})(?:\D|$)/);
  if (!m) return null;
  const d = `${m[3]}-${m[2]}-${m[1]}`;
  return Number.isNaN(Date.parse(d)) ? null : d;
}

const REFUND = /^(dev(ol)?(ucao)?|estorno|est\b|devolucao)/;
/**
 * Devolução pareada no extrato da conta: "DEV PAG BOL +307,03" e um "PAG BOLETO … -307,03" no mesmo dia.
 * O par sai dos totais (excluded) para um pagamento que voltou não inflar despesa nem receita. Cada linha entra em no máximo um par.
 */
export function pairRefunds(lines: Line[]): Line[] {
  const used = new Set<number>();
  const out = lines.map(l => ({ ...l }));
  out.forEach((l, i) => {
    if (l.amount_minor <= 0 || !REFUND.test(normDesc(l.description))) return;
    const j = out.findIndex((o, k) => k !== i && !used.has(k) && o.amount_minor === -l.amount_minor && Math.abs(daysBetween(o.date, l.date)) <= 1);
    if (j < 0) return;
    used.add(i); used.add(j);
    for (const x of [l, out[j]]) { x.excluded = true; x.refund = true; }
  });
  return out;
}
