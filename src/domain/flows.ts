// 6.2 Fluxos e totais. Fluxo vem do `kind` da categoria; nunca do sinal do valor.
import type { Transaction } from './types';
import { alive } from './types';
import { kindOf, type CatIndex } from './categories';

export interface Totals {
  income: number;        // 6.2.1 receitas (valor de exibição, em módulo)
  expense: number;       // 6.2.1 despesas (em módulo)
  investedNet: number;   // 6.2.2 investido líquido = −Σ amount das categorias investment
  transfer: number;      // 6.2.4 transferências, à parte (Σ com sinal)
  balance: number;       // 6.2.3 saldo = receitas − despesas − investido líquido
  plannedCount: number;  // 6.2.6 quantos previstos entraram no total
}

/** 6.2.5: lançamento excluído (ou apagado) fica fora de tudo. */
export const counts = (t: Transaction) => alive(t) && !t.excluded;

export function totals(txs: Transaction[], idx: CatIndex): Totals {
  let inc = 0, exp = 0, inv = 0, tr = 0, planned = 0;
  for (const t of txs) {
    if (!counts(t)) continue;
    if (t.status === 'planned') planned++;
    switch (kindOf(t.category_id, idx)) {
      case 'income': inc += t.amount_minor; break;      // estorno de receita (negativo) abate
      case 'expense': exp -= t.amount_minor; break;     // despesa é negativa; estorno (positivo) abate
      case 'investment': inv -= t.amount_minor; break;  // aporte negativo soma; resgate positivo abate
      case 'transfer': tr += t.amount_minor; break;
    }
  }
  return { income: inc, expense: exp, investedNet: inv, transfer: tr, balance: inc - exp - inv, plannedCount: planned };
}

/** Valor de um lançamento na direção do seu fluxo (receita +, despesa +, investido +), usado nas quebras por categoria. */
export function flowAmount(t: Transaction, idx: CatIndex): number {
  return kindOf(t.category_id, idx) === 'income' || kindOf(t.category_id, idx) === 'transfer' ? t.amount_minor : -t.amount_minor;
}
