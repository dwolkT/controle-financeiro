// Gera tests/fixtures/itau/fatura-cartao.pdf (sintético, anonimizado) a partir de fatura-cartao-pdf.txt, no layout
// da fatura do Itaú: cabeçalho e duas colunas por página, cada campo como um trecho de texto separado.
// Uso: node tools/make-pdf-fixture.mjs   (sem dependências; Helvetica, WinAnsi)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(path.join(root, 'tests/fixtures/itau/fatura-cartao-pdf.txt'), 'utf8').split('\n').filter(Boolean);
const W = 595, H = 842, FS = 7, LH = 9, TOP = 800, BOTTOM = 40;
const COLS = [30, 310], COLW = 250;
const head = src.slice(0, 3), body = src.slice(3);
const perCol = Math.floor((TOP - BOTTOM - head.length * LH - 20) / LH);

const esc = s => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const width = s => s.length * FS * 0.5;   // aproximação; o pdf.js usa as métricas da fonte
function cells(line, x0, y, prev = '') {
  const parts = line.split('\t');
  const out = [];
  if (/^\d{2}\/\d{2}$/.test(parts[0]) && parts.length >= 3) {
    out.push([x0, y, parts[0]], [x0 + 27, y, parts[1]]);
    if (parts.length === 4) out.push([x0 + 140, y, parts[2]]);
    out.push([x0 + COLW - width(parts.at(-1)), y, parts.at(-1)]);
  } else if (parts.length > 1 && /,\d{2}$/.test(parts.at(-1))) {
    out.push([x0, y, parts.slice(0, -1).join(' ')], [x0 + COLW - width(parts.at(-1)), y, parts.at(-1)]);
  } else if (/^\d{2}\/\d{2}\t/.test(prev) && /^[A-ZÀ-Ú]/.test(line)) out.push([x0 + 27, y, parts.join(' ')]);   // categoria do Itaú, recuada sob a descrição
  else out.push([x0, y, parts.join(' ')]);
  return out;
}
const pages = [];
let i = 0, first = true;
while (i < body.length) {
  const texts = [];
  let top = TOP;
  if (first) { head.forEach((l, k) => texts.push(...cells(l, COLS[0], TOP - k * LH))); top = TOP - head.length * LH - 20; first = false; }
  for (const x0 of COLS) for (let k = 0; k < perCol && i < body.length; k++, i++) texts.push(...cells(body[i], x0, top - k * LH, body[i - 1]));
  pages.push(texts);
}

const objs = [];
const add = s => { objs.push(s); return objs.length; };
const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
const pagesId = objs.length + 1 + pages.length * 2;
const kids = [];
for (const texts of pages) {
  const stream = texts.map(([x, y, s]) => `BT /F1 ${FS} Tf ${x.toFixed(1)} ${y} Td (${esc(s)}) Tj ET`).join('\n');
  const content = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
  kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
}
add(`<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);
const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
const offs = [];
objs.forEach((o, k) => { offs.push(Buffer.byteLength(pdf, 'latin1')); pdf += `${k + 1} 0 obj\n${o}\nendobj\n`; });
const xref = Buffer.byteLength(pdf, 'latin1');
pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(path.join(root, 'tests/fixtures/itau/fatura-cartao.pdf'), Buffer.from(pdf, 'latin1'));
console.log(`fatura-cartao.pdf: ${pages.length} páginas, ${body.length} linhas`);
