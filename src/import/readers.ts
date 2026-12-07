// Leitores: arquivo ou texto colado → fonte com texto e linhas/colunas. Nenhuma regra de negócio aqui.
import { decodeBytes, splitDelimited } from './table';

export interface Source { name: string; kind: 'csv' | 'xlsx' | 'pdf' | 'html' | 'text'; text: string; rows: string[][] }

export const ACCEPT = '.csv,.txt,.tsv,.ofx,.xlsx,.xls,.pdf,text/csv,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';

export class ReadError extends Error {}

export function fromText(text: string, name = 'Texto colado'): Source {
  const clean = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  return { name, kind: 'text', text: clean, rows: splitDelimited(clean) };
}

/** Tabela HTML (vários bancos exportam ".xls" que na verdade é HTML). */
export function htmlRows(html: string): string[][] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('tr')].map(tr => [...tr.querySelectorAll('td,th')].map(c => (c.textContent ?? '').replace(/\s+/g, ' ').trim()))
    .filter(r => r.some(Boolean));
}

const ext = (name: string) => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';

export async function readFile(file: File): Promise<Source> {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 8));
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  const isPdf = String.fromCharCode(...head.slice(0, 5)) === '%PDF-';
  const isOle = head[0] === 0xd0 && head[1] === 0xcf;
  const name = file.name;
  if (isPdf) return readPdf(buf, name);
  if (isZip) {
    const { readXlsx } = await import('./xlsx');
    const rows = await readXlsx(buf);
    return { name, kind: 'xlsx', rows, text: rows.map(r => r.join('\t')).join('\n') };
  }
  if (isOle) throw new ReadError(`"${name}" está no formato antigo do Excel (.xls). Abra no Excel e salve como .xlsx ou .csv, ou copie as linhas e cole na caixa de texto.`);
  const text = decodeBytes(buf);
  if (/<table/i.test(text) && (ext(name) === 'xls' || /<html/i.test(text))) {
    const rows = htmlRows(text);
    return { name, kind: 'html', rows, text: rows.map(r => r.join('\t')).join('\n') };
  }
  if (!/[\n\t;,]/.test(text) && text.length > 0 && /[\x00-\x08]/.test(text)) throw new ReadError(`Não consegui ler "${name}". Use CSV, TXT, XLSX ou PDF com texto.`);
  return { name, kind: 'csv', text, rows: splitDelimited(text) };
}

/** PDF com texto (não escaneado): reconstrói as linhas pela posição vertical de cada trecho. */
async function readPdf(buf: ArrayBuffer, name: string): Promise<Source> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent();
    const items = (content.items as { str: string; transform: number[] }[]).filter(i => 'str' in i && i.str.trim());
    const byY = new Map<number, { x: number; s: string }[]>();
    for (const it of items) {
      const y = Math.round(it.transform[5] / 2) * 2;
      const key = [...byY.keys()].find(k => Math.abs(k - y) <= 2) ?? y;
      if (!byY.has(key)) byY.set(key, []);
      byY.get(key)!.push({ x: it.transform[4], s: it.str.trim() });
    }
    for (const y of [...byY.keys()].sort((a, b) => b - a)) lines.push(byY.get(y)!.sort((a, b) => a.x - b.x).map(i => i.s).join('\t'));
  }
  if (!lines.length) throw new ReadError(`"${name}" não tem texto (parece escaneado). Use o CSV ou XLSX do banco, ou copie e cole as linhas.`);
  const text = lines.join('\n');
  return { name, kind: 'pdf', text, rows: lines.map(l => l.split('\t')) };
}
