// Montagem de linhas de texto de um PDF a partir dos trechos posicionados (x, y) que o pdf.js devolve.
// Faturas como a do Itaú têm duas colunas lado a lado: em cada faixa de duas colunas, sai primeiro a esquerda
// e depois a direita. Parágrafos de largura inteira (que atravessam a divisa) ficam como estão, na ordem.

export interface PdfItem { s: string; x: number; y: number; w: number }
export interface PdfPage { width: number; items: PdfItem[] }

interface Row { y: number; its: PdfItem[] }
function group(items: PdfItem[]): Row[] {
  const rows: Row[] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y)) {
    const row = rows.find(r => Math.abs(r.y - it.y) <= 2);
    if (row) row.its.push(it); else rows.push({ y: it.y, its: [it] });
  }
  return rows.sort((a, b) => b.y - a.y);
}
const join = (its: PdfItem[]) => its.sort((a, b) => a.x - b.x).map(i => i.s.trim()).filter(Boolean).join('\t');

/**
 * x onde começa a coluna da direita, ou null. É o menor x, entre 40% e 80% da largura, em que começam pelo menos
 * 5 trechos que não são valores e, na maioria dessas linhas, há mais texto à direita (assim a coluna de valores,
 * de um extrato de uma coluna ou da coluna da esquerda, não é confundida com o começo de uma segunda coluna).
 */
export function columnSplit(p: PdfPage): number | null {
  const rows = group(p.items);
  const starts = new Map<number, { n: number; more: number; money: number }>();
  const MONEY = /^[-−]?\s*(R\$\s*)?[-−]?\s*[\d.]+,\d{2}$/;
  for (const r of rows) for (const it of r.its) {
    const k = Math.round(it.x);
    if (k < p.width * 0.4 || k > p.width * 0.8) continue;
    const e = starts.get(k) ?? { n: 0, more: 0, money: 0 };
    e.n++;
    if (MONEY.test(it.s.trim())) e.money++;
    if (r.its.some(o => o.x > it.x + it.w)) e.more++;
    starts.set(k, e);
  }
  const ok = [...starts].filter(([, e]) => e.n >= 5 && e.more / e.n >= 0.35 && e.money / e.n < 0.3).map(([x]) => x).sort((a, b) => a - b);
  if (!ok.length) return null;
  const x = ok[0];
  // precisa haver conteúdo à esquerda na mesma faixa (senão é só recuo)
  return rows.some(r => r.its.some(i => Math.round(i.x) === x) && r.its.some(i => i.x + i.w < x - 4)) ? x - 1 : null;
}

export function pdfLines(pages: PdfPage[]): string[] {
  const out: string[] = [];
  for (const p of pages) {
    const items = p.items.filter(i => i.s.trim());
    const split = columnSplit({ ...p, items });
    const rows = group(items);
    if (split == null) { out.push(...rows.map(r => join(r.its)).filter(Boolean)); continue; }
    let left: PdfItem[] = [], right: PdfItem[] = [];
    const flush = () => {
      out.push(...group(left).map(r => join(r.its)), ...group(right).map(r => join(r.its)));
      left = []; right = [];
    };
    for (const r of rows) {
      if (r.its.some(i => i.x < split && i.x + i.w > split + 2)) { flush(); out.push(join(r.its)); continue; }
      for (const i of r.its) (i.x < split ? left : right).push(i);
    }
    flush();
  }
  return out.filter(Boolean);
}
