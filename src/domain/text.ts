// Comparação de descrições: sem acento, sem números, sem marcas de parcela/data original.

/** "UBER *TRIP 12/11 (parcela 03/10)" → "uber trip". Base da duplicidade e da categorização pelo histórico. */
export function normDesc(s: string): string {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\((?:orig\.|parcela)[^)]*\)/g, ' ')
    .replace(/\bparc(?:ela)?\.?\s*\d*\s*(?:\/|de)?\s*\d*/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^a-z ]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

const bigrams = (s: string) => { const b = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); b.set(k, (b.get(k) ?? 0) + 1); } return b; };
/** Similaridade de Dice por bigramas, 0 a 1, sobre as descrições já normalizadas. */
export function similarity(a: string, b: string): number {
  const x = normDesc(a).replace(/ /g, ''), y = normDesc(b).replace(/ /g, '');
  if (!x || !y) return x === y ? 1 : 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const bx = bigrams(x), by = bigrams(y);
  let inter = 0;
  for (const [k, n] of bx) inter += Math.min(n, by.get(k) ?? 0);
  return (2 * inter) / (x.length - 1 + y.length - 1);
}

/** Hash curto (FNV-1a) só para detectar duplicidade; nunca usado como id (lição 16). */
export function contentHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
