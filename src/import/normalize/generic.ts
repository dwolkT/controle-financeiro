// Normalizadores genéricos: tabela com cabeçalho (Data / Lançamento / Parcelamento / Valor, comum na fatura do Itaú
// em XLSX ou CSV), tabela sem cabeçalho (data na 1ª coluna e valor na última) e texto livre (colado ou de PDF).
import type { Normalizer, Parsed, RawLine, Skipped } from './types';
import { parseAmount, parseDate } from '../table';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const INST = /^(\d{1,2})\s*\/\s*(\d{1,2})$/;
export const parseInstallment = (s: string | undefined) => {
  const m = s?.trim().match(INST) ?? s?.trim().match(/^parc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})$/i);
  if (!m) return undefined;
  const number = +m[1], total = +m[2];
  return number >= 1 && total >= 2 && number <= total ? { number, total } : undefined;
};
/** "LOJA PARC 03/10" ou "LOJA PARCELA 3 DE 10" no fim da descrição. */
function installmentInDesc(desc: string) {
  const m = desc.match(/\s*\(?\bparc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\)?\s*$/i);
  const inst = m && parseInstallment(`${m[1]}/${m[2]}`);
  return inst ? { inst, desc: desc.slice(0, m.index).trim() } : null;
}

export interface Columns { date: number; desc: number; value: number; parc: number }
export function guessColumns(header: string[]): Columns {
  const h = header.map(norm);
  const find = (re: RegExp, not?: RegExp) => h.findIndex(x => re.test(x) && !(not && not.test(x)));
  const valueBr = find(/valor.*r\$|r\$|valor em reais/);
  return {
    date: find(/^data|^date|dt\.? ?lanc/),
    desc: find(/lancamento|descri|historico|detalhe|estabelecimento|memo/, /data|valor/),
    value: valueBr >= 0 ? valueBr : find(/^valor|value|amount|quantia/, /us\$|dolar|dólar/),
    parc: find(/parcel/),
  };
}

function buildLine(date: string | null, desc: string, amountRaw: string, parcRaw: string | undefined, raw: string, skipped: Skipped[]): RawLine | null {
  const amount = parseAmount(amountRaw);
  let description = desc.replace(/\s+/g, ' ').trim();
  if (!date) return null;
  if (amount == null || !description) { skipped.push({ raw, reason: 'linha fora do padrão' }); return null; }
  if (amount === 0) { skipped.push({ raw, reason: 'valor zero' }); return null; }
  let installment = parseInstallment(parcRaw);
  if (!installment) { const d = installmentInDesc(description); if (d) { installment = d.inst; description = d.desc; } }
  return { date, description, amount_minor: amount, ...(installment ? { installment } : {}), raw };
}

export const headerTable: Normalizer = {
  id: 'tabela-com-cabecalho',
  detect(rows) {
    const i = rows.findIndex(r => { const c = guessColumns(r); return c.date >= 0 && c.value >= 0 && c.desc >= 0; });
    return i >= 0 ? 0.9 : 0;
  },
  parse(rows, _text, ctx): Parsed {
    const info = invoiceInfo(rows);
    let cols: Columns | null = null;
    const lines: RawLine[] = [], skipped: Skipped[] = [];
    let cardHint = false;
    for (const r of rows) {
      const c = guessColumns(r);
      if (c.date >= 0 && c.value >= 0 && c.desc >= 0) { cols = c; cardHint ||= c.parc >= 0; continue; }   // cabeçalho (pode repetir por seção)
      if (!cols) continue;
      const raw = r.filter(Boolean).join(' | ');
      const line = buildLine(parseDate(r[cols.date], ctx.ref, ctx.notAfter), r[cols.desc] ?? '', r[cols.value] ?? '', cols.parc >= 0 ? r[cols.parc] : undefined, raw, skipped);
      if (line) lines.push(line);
    }
    return { format: 'tabela-com-cabecalho', lines, skipped, cardHint: cardHint || !!info.dueDate, ...info };
  },
};

/**
 * Cabeçalho de fatura em planilha (Itaú: "Cartão | Valor | Vencimento" e, na linha de baixo, os valores):
 * vencimento, total impresso e final do cartão. Usado para preencher a tela e conferir o total calculado.
 */
export function invoiceInfo(rows: string[][]): { dueDate?: string; printedTotal_minor?: number; last4?: string } {
  const out: { dueDate?: string; printedTotal_minor?: number; last4?: string } = {};
  for (let i = 0; i < Math.min(rows.length - 1, 30); i++) {
    const r = rows[i].map(norm);
    const vi = r.findIndex(c => /^vencimento/.test(c));
    if (vi < 0) continue;
    const below = rows[i + 1];
    const due = parseDate(below[vi]);
    if (due) out.dueDate = due;
    const ti = r.findIndex(c => /^(valor|total)/.test(c));
    const total = ti >= 0 ? parseAmount(below[ti]) : null;
    if (total != null) out.printedTotal_minor = total;
    const last4 = below.join(' ').match(/final\s*(\d{4})/i)?.[1];
    if (last4) out.last4 = last4;
    break;
  }
  return out;
}

export const positionalTable: Normalizer = {
  id: 'tabela-sem-cabecalho',
  detect(rows) {
    const multi = rows.filter(r => r.length >= 3);
    if (multi.length < 1 || multi.length < rows.length * 0.6) return 0;
    const ok = multi.filter(r => parseDate(r[0]) && parseAmount(lastFilled(r)) != null).length;
    return ok / rows.length >= 0.6 ? 0.7 : 0;
  },
  parse(rows, _text, ctx): Parsed {
    const lines: RawLine[] = [], skipped: Skipped[] = [];
    for (const r of rows) {
      const raw = r.filter(Boolean).join(' | ');
      const date = parseDate(r[0], ctx.ref, ctx.notAfter);
      if (!date || r.length < 3) { if (r.some(Boolean)) skipped.push({ raw, reason: 'sem data na 1ª coluna' }); continue; }
      const li = lastIndexFilled(r);
      const mid = r.slice(1, li).filter(Boolean);
      const parc = mid.length > 1 && parseInstallment(mid[mid.length - 1]) ? mid.pop() : undefined;
      const line = buildLine(date, mid.join(' '), r[li], parc, raw, skipped);
      if (line) lines.push(line);
    }
    return { format: 'tabela-sem-cabecalho', lines, skipped };
  },
};
const lastIndexFilled = (r: string[]) => { for (let i = r.length - 1; i >= 0; i--) if (r[i]) return i; return -1; };
const lastFilled = (r: string[]) => r[lastIndexFilled(r)];

// ---------- texto livre ----------
const DATE_START = /^(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{1,2}\s+(?:de\s+)?(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?)(?=\s|$)/i;
const AMOUNT_END = /(?:^|\s)((?:-\s*|−\s*)?(?:R\$\s*)?[-−]?\s*\d{1,3}(?:\.\d{3})*,\d{2}(?:\s*[DC-])?)$/;

/**
 * Uma linha por lançamento ("08/11 UBER *TRIP 23,90", "08/11/2026 LOJA X parcela 03/10 R$ 100,00")
 * ou em blocos (data numa linha, descrição na seguinte, valor na outra), como sai ao copiar do site do banco.
 */
export const freeText: Normalizer = {
  id: 'texto-livre',
  detect(_rows, text) {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    const hits = lines.filter(l => DATE_START.test(l)).length;
    return hits >= 1 ? 0.5 : 0;
  },
  parse(_rows, text, ctx): Parsed {
    const all = text.split('\n').map(l => l.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const lines: RawLine[] = [], skipped: Skipped[] = [];
    let i = 0;
    while (i < all.length) {
      const l = all[i];
      const dm = l.match(DATE_START);
      if (!dm) { i++; continue; }
      const date = parseDate(dm[1], ctx.ref, ctx.notAfter);
      let rest = l.slice(dm[0].length).trim();
      const raw = [l];
      // bloco: junta as próximas linhas até achar o valor (no máximo 4)
      let j = i + 1;
      while (!AMOUNT_END.test(rest) && j < all.length && j - i <= 4 && !DATE_START.test(all[j])) { rest = `${rest} ${all[j]}`.trim(); raw.push(all[j]); j++; }
      const am = rest.match(AMOUNT_END);
      if (!date || !am) { skipped.push({ raw: raw.join(' '), reason: 'sem valor' }); i = Math.max(j, i + 1); continue; }
      let desc = rest.slice(0, am.index).trim();
      let parc: string | undefined;
      const pm = desc.match(/\s(\d{1,2}\/\d{1,2})$/);
      if (pm && /parc/i.test(desc.slice(0, pm.index).slice(-10))) { parc = pm[1]; desc = desc.slice(0, pm.index).replace(/\s*parc(?:ela)?\.?$/i, '').trim(); }
      const line = buildLine(date, desc, am[1], parc, raw.join(' '), skipped);
      if (line) lines.push(line);
      i = j;
    }
    return { format: 'texto-livre', lines, skipped };
  },
};
