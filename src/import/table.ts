// Utilitários de leitura: texto (UTF-8 ou Windows-1252), tabelas delimitadas, datas e valores em formato brasileiro.
import type { DateStr } from '../domain/types';

/** Bytes → texto. Tenta UTF-8 estrito; se falhar (exportação antiga de banco), usa Windows-1252. */
export function decodeBytes(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s: string;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { s = new TextDecoder('windows-1252').decode(bytes); }
  return s.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

/** Separador mais provável pelas primeiras linhas: tab, `;` ou `,` (fora de aspas). */
export function detectDelimiter(text: string): '\t' | ';' | ',' | null {
  const lines = text.split('\n').filter(l => l.trim()).slice(0, 12);
  if (!lines.length) return null;
  const count = (l: string, d: string) => { let n = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === d && !q) n++; } return n; };
  let best: '\t' | ';' | ',' | null = null, bestScore = 0;
  for (const d of ['\t', ';', ','] as const) {
    const counts = lines.map(l => count(l, d)).sort((a, b) => a - b);
    const min = counts[Math.floor(counts.length / 2)];   // mediana: título ou rodapé sem separador não atrapalha
    // vírgula só vale se aparecer de forma consistente (vírgula decimal confunde)
    const score = d === ',' ? (min >= 2 ? min : 0) : min;
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

/** Divide uma linha respeitando aspas ("a;b" e "" como aspas escapadas). */
export function splitLine(line: string, d: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; continue; }
    if (ch === d && !q) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function splitDelimited(text: string): string[][] {
  const d = detectDelimiter(text);
  const lines = text.split('\n').filter(l => l.trim());
  return d ? lines.map(l => splitLine(l, d)) : lines.map(l => [l.trim()]);
}

/**
 * Valor brasileiro → centavos. Aceita "R$ −14.562,16", "-1.516,72", "1516.72", "(12,34)", "12,34 D" (débito) e "12,34-".
 * null se não for um valor.
 */
export function parseAmount(raw: string | number | undefined | null): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) : null;
  let s = raw.replace(/ /g, ' ').trim();
  if (!s) return null;
  if (/^-?\d+\.\d{4,}$/.test(s)) return Math.round(Number(s) * 100);   // número cru de planilha (104.38000000001)
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/\s*D$/i.test(s) && /\d/.test(s)) { neg = true; s = s.replace(/\s*D$/i, ''); }
  else s = s.replace(/\s*C$/i, '');
  s = s.replace(/R\$\s*/gi, '').replace(/\s/g, '');
  if (/^[-−–+]/.test(s)) { neg = neg || s[0] !== '+'; s = s.slice(1); }
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  s = s.replace(/^R\$/i, '');
  if (/^[-−–]/.test(s)) { neg = true; s = s.slice(1); }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  if (s.includes(',')) {
    if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(s)) return null;
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');   // 1.234 (milhar sem centavos)
  else if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [int, dec = ''] = s.split('.');
  const v = Number(int) * 100 + Number(dec.padEnd(2, '0'));
  return neg ? -v : v;
}

const pad = (n: number | string) => String(n).padStart(2, '0');
const valid = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || y < 1990 || y > 2100) return false;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d;
};
const MESES: Record<string, number> = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };

/**
 * Data → AAAA-MM-DD. Aceita dd/mm/aaaa, dd/mm/aa, dd-mm-aaaa, aaaa-mm-dd, "08 nov", "08/11" (sem ano)
 * e número de série do Excel. Sem ano: com `notAfter`, o ano mais recente em que a data não passa dele (fatura);
 * senão, o ano que deixa a data mais perto de `ref` (sem passar de 300 dias à frente).
 */
export function parseDate(raw: string | number | undefined | null, ref?: DateStr, notAfter?: DateStr): DateStr | null {
  if (raw == null) return null;
  if (typeof raw === 'number' || /^\d{5}(\.\d+)?$/.test(String(raw).trim())) {
    const n = Number(raw);
    if (n < 30000 || n > 80000) return null;
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10);
  }
  const s = raw.trim().toLowerCase();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?!\d)/);
  if (m) {
    let y = +m[3];
    if (m[3].length === 2) y += 2000;
    else if (m[3].length === 3) return null;
    return valid(y, +m[2], +m[1]) ? `${y}-${pad(m[2])}-${pad(m[1])}` : null;
  }
  m = s.match(/^(\d{1,2})(?:\/(\d{1,2})|\s+(?:de\s+)?([a-zç]{3})[a-zç]*\.?)(?![\d/])/);
  if (m) {
    const d = +m[1], mo = m[2] ? +m[2] : MESES[m[3]];
    if (!mo) return null;
    if (notAfter) {   // fatura de cartão: a compra nunca é depois do vencimento → o ano mais recente que não passa dele
      const ny = +notAfter.slice(0, 4);
      for (const y of [ny, ny - 1, ny - 2]) if (valid(y, mo, d) && `${y}-${pad(mo)}-${pad(d)}` <= notAfter) return `${y}-${pad(mo)}-${pad(d)}`;
      return null;
    }
    const base = ref ?? new Date().toISOString().slice(0, 10);
    const ry = +base.slice(0, 4);
    for (const y of [ry, ry - 1, ry + 1].sort((a, b) => Math.abs(dist(a)) - Math.abs(dist(b)))) {
      if (valid(y, mo, d) && dist(y) <= 300 && dist(y) >= -400) return `${y}-${pad(mo)}-${pad(d)}`;
    }
    function dist(y: number) { return (Date.UTC(y, mo - 1, d) - Date.parse(base)) / 86_400_000; }
  }
  return null;
}

/** Vencimento da fatura escrito no texto ("Vencimento: 10/12/2026", "fatura com vencimento em 10/12/2026"). */
export function detectDueDate(text: string): DateStr | null {
  for (const line of text.split('\n').slice(0, 120)) {
    if (!/venc/i.test(line)) continue;
    const m = line.match(/(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})/);
    const d = m && parseDate(m[1]);
    if (d) return d;
  }
  return null;
}

/** Total impresso na fatura ("Total desta fatura 1.234,56"). */
export function detectPrintedTotal(text: string): number | null {
  const m = text.match(/total desta fatura[\s:=]*(?:R\$\s*)?(-?\s*[\d.]+,\d{2})/i);
  return m ? parseAmount(m[1]) : null;
}
