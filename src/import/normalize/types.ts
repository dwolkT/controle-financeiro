import type { DateStr } from '../../domain/types';

/** Linha normalizada: data, descrição como veio, valor em centavos com o sinal do arquivo, parcela. */
export interface RawLine {
  date: DateStr; description: string; amount_minor: number; installment?: { number: number; total: number }; raw: string;
  /** Categoria impressa pelo emissor (ex.: "VESTUÁRIO" na fatura do Itaú). Só pista para a sugestão. */
  issuerCategory?: string;
  /** Parcela de uma próxima fatura ("Compras parceladas - próximas faturas"): entra como previsto. */
  future?: boolean;
}
export interface Skipped { raw: string; reason: string }
export interface Parsed {
  format: string;           // id do normalizador que leu
  lines: RawLine[];
  skipped: Skipped[];
  /** O formato indica fatura de cartão (coluna de parcelamento, cabeçalho de fatura). */
  cardHint?: boolean;
  /** Lidos do próprio arquivo, quando existem (ex.: cabeçalho da fatura do Itaú em XLSX). */
  dueDate?: DateStr;
  printedTotal_minor?: number;
  last4?: string;
}
export interface NormalizeCtx { ref: DateStr; /** Fatura: datas sem ano não passam desta data (vencimento + alguns dias). */ notAfter?: DateStr }
export interface Normalizer {
  id: string;
  /** 0 a 1: quanto a fonte parece deste formato. */
  detect(rows: string[][], text: string): number;
  parse(rows: string[][], text: string, ctx: NormalizeCtx): Parsed;
}
