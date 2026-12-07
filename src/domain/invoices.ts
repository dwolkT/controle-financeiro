// Faturas de cartão (6.4) e Conciliação (6.5). Funções puras; a tela só grava o que elas devolvem.
import type { Account, Category, DateStr, Id, Invoice, InvoicePart, Timestamp, Transaction } from './types';
import { alive } from './types';
import { daysBetween } from './dates';
import { newId } from './ids';
import { normText } from './transactions';

/** 6.5.1: abaixo desta diferença (R$ 1,00) a fatura está conferida. */
export const TOLERANCE_MINOR = 100;

/** 6.4.1: a fatura é identificada por (cartão, vencimento). */
export const findInvoice = (invoices: Invoice[], accountId: Id, due: DateStr) =>
  invoices.find(i => alive(i) && i.account_id === accountId && i.due_date === due);

const sumParts = (parts: InvoicePart[] | undefined) => (parts ?? []).reduce((s, p) => s + p.amount_minor, 0);

/**
 * 6.4.1: cada importação do mesmo cartão e vencimento **soma** uma parte; nunca sobrescreve.
 * O total segue a soma das partes, exceto se foi corrigido à mão (`total_manual`).
 */
export function addPart(existing: Invoice | undefined, p: { accountId: Id; due: DateStr; part: InvoicePart; now: Timestamp; id?: Id }): Invoice {
  const base: Invoice = existing ?? { id: p.id ?? newId('ivc'), account_id: p.accountId, due_date: p.due, total_minor: 0, parts: [], created_at: p.now };
  const parts = p.part.amount_minor > 0 ? [...(base.parts ?? []), p.part] : (base.parts ?? []);
  return { ...base, parts, total_minor: base.total_manual ? base.total_minor : sumParts(parts), updated_at: p.now };
}

/** 6.4.1: total editado à mão marca `total_manual`; `null` volta ao total calculado pelas partes. */
export function setTotal(inv: Invoice, minor: number | null, now: Timestamp): Invoice {
  if (minor == null) return { ...inv, total_manual: false, total_minor: sumParts(inv.parts), updated_at: now };
  return { ...inv, total_manual: true, total_minor: Math.max(0, Math.round(minor)), updated_at: now };
}

/** 6.5: vincula (ou desvincula, com `null`) o pagamento feito na conta corrente. */
export function linkPayment(inv: Invoice, txId: Id | null, now: Timestamp): Invoice {
  const { payment: _old, ...rest } = inv;
  return txId ? { ...rest, payment: { transaction_id: txId, linked_at: now }, updated_at: now } : { ...rest, updated_at: now };
}

export type InvoiceState = 'unpaid' | 'ok' | 'diverge';
export interface InvoiceView { paid_minor: number | null; diff_minor: number | null; state: InvoiceState; payment?: Transaction; missingPayment: boolean }

/** 6.5.1 (derivado, não gravado): pago, diferença (pago − total) e estado. */
export function invoiceView(inv: Invoice, txById: Map<Id, Transaction>): InvoiceView {
  const pay = inv.payment ? txById.get(inv.payment.transaction_id) : undefined;
  if (!pay || !alive(pay)) return { paid_minor: null, diff_minor: null, state: 'unpaid', missingPayment: !!inv.payment };
  const paid = -pay.amount_minor;
  const diff = paid - inv.total_minor;
  return { paid_minor: paid, diff_minor: diff, state: Math.abs(diff) < TOLERANCE_MINOR ? 'ok' : 'diverge', payment: pay, missingPayment: false };
}

const PAY_WORDS = ['pagamento efetuado', 'debito automatico', 'débito automático'].map(normText);
const PAY_SUB = normText('Pagto Cartão de Crédito');

/** 6.5.3: o lançamento tem cara de pagamento de fatura? (subcategoria "Pagto Cartão de Crédito" ou o texto do banco). */
export function looksLikeCardPayment(t: Transaction, catById: Map<Id, Category>): boolean {
  const sub = t.subcategory_id ? catById.get(t.subcategory_id) : undefined;
  if (sub && normText(sub.name) === PAY_SUB) return true;
  const hay = [t.description, t.description_raw ?? '', sub?.name ?? ''].map(normText).join(' | ');
  return PAY_WORDS.some(w => hay.includes(w));
}

/**
 * 6.5.3: candidatos ao pagamento da fatura. Saídas em contas que não são cartão, com cara de pagamento,
 * ainda não vinculadas a outra fatura. O débito agendado (previsto) também vale: ao ser realizado, mantém o id. Valor igual ao total (±R$ 1,00) primeiro; depois, mais perto do vencimento.
 */
export function paymentCandidates(inv: Invoice, txs: Transaction[], accounts: Account[], cats: Category[], invoices: Invoice[]): Transaction[] {
  const cardIds = new Set(accounts.filter(a => a.type === 'credit_card').map(a => a.id));
  const catById = new Map(cats.map(c => [c.id, c]));
  const taken = new Set(invoices.filter(i => alive(i) && i.id !== inv.id && i.payment).map(i => i.payment!.transaction_id));
  const equal = (t: Transaction) => Math.abs(-t.amount_minor - inv.total_minor) < TOLERANCE_MINOR;
  // desempate: a descrição cita o nome do cartão ("PERS BLACK" para o cartão "Black")
  const words = normText(accounts.find(a => a.id === inv.account_id)?.name ?? '').split(/[^a-z0-9]+/).filter(w => w.length >= 3);
  const names = (t: Transaction) => words.some(w => new RegExp(`\\b${w}\\b`).test(normText(t.description)));
  return txs
    .filter(t => alive(t) && !t.excluded && t.amount_minor < 0 && !cardIds.has(t.account_id) && !taken.has(t.id) && looksLikeCardPayment(t, catById))
    .sort((a, b) => Number(equal(b)) - Number(equal(a))
      || Math.abs(daysBetween(inv.due_date, a.posted_date)) - Math.abs(daysBetween(inv.due_date, b.posted_date))
      || Number(names(b)) - Number(names(a))
      || a.id.localeCompare(b.id));
}
