import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseAmount, parseDate } from '../../src/import/table';
import { readXlsx } from '../../src/import/xlsx';
import { fromText, type Source } from '../../src/import/readers';
import { normalize } from '../../src/import/normalize';
import { commit, hintsFor, prepare, type PrepareInput } from '../../src/import';
import { DEFAULT_CATEGORIES } from '../../src/domain/categories';
import { applyCardRules, exportDateFromName, isCardPayment } from '../../src/domain/import';
import { matchLines } from '../../src/domain/dedup';
import { stalePlanned } from '../../src/domain/cleanup';
import { buildHistory, suggestCategory } from '../../src/domain/categorize';
import { normDesc, similarity } from '../../src/domain/text';
import { DEFAULT_CALENDAR } from '../../src/domain/periods';
import type { Transaction } from '../../src/domain/types';
import { decodeBytes } from '../../src/import/table';

const FIX = path.resolve(__dirname, '../fixtures/itau');
const txt = (name: string): Source => ({ ...fromText(decodeBytes(readFileSync(path.join(FIX, name))), name), kind: 'csv' });
async function xlsx(name: string): Promise<Source> {
  const b = readFileSync(path.join(FIX, name));
  const rows = await readXlsx(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  return { name, kind: 'xlsx', rows, text: rows.map(r => r.join('\t')).join('\n') };
}
const ACC = 'acc_teste0001';
const base = (p: Partial<PrepareInput>): PrepareInput => ({ sources: [], accountId: ACC, isCard: false, dueDate: null, existing: [], categories: DEFAULT_CATEGORIES, today: '2026-12-07', ...p });
const save = (rows: ReturnType<typeof prepare>['rows']) => commit(rows, { accountId: ACC, ownerId: 'usr_teste0001', now: '2026-12-07T12:00:00.000Z' });
const tx = (p: Partial<Transaction>): Transaction => ({ id: `tx_${Math.random().toString(36).slice(2, 12)}`, account_id: ACC, posted_date: '2026-11-10', description: 'X', amount_minor: -100, status: 'posted', category_id: 'cat_sys_outros', ...p });

describe('leitura: valores, datas e separador', () => {
  it('valores em formato brasileiro e de planilha', () => {
    expect(parseAmount('R$ −14.562,16')).toBe(-1456216);
    expect(parseAmount('-1.516,72')).toBe(-151672);
    expect(parseAmount('R$ 100,00')).toBe(10000);
    expect(parseAmount('- R$ 1.250,00')).toBe(-125000);
    expect(parseAmount('(12,34)')).toBe(-1234);
    expect(parseAmount('12,34 D')).toBe(-1234);
    expect(parseAmount('18.9')).toBe(1890);
    expect(parseAmount('104.38000000001')).toBe(10438);
    expect(parseAmount('1170')).toBe(117000);
    expect(parseAmount('Parcela 1 de 4')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
  it('datas: dd/mm/aaaa, série do Excel, sem ano (pelo vencimento)', () => {
    expect(parseDate('01/08/2026')).toBe('2026-08-01');
    expect(parseDate('46240')).toBe('2026-08-06');
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('20/12', '2027-01-10')).toBe('2026-12-20');
    expect(parseDate('05/01', '2027-01-10')).toBe('2027-01-05');
    expect(parseDate('08 nov', '2026-12-10')).toBe('2026-11-08');
  });
  it('separador detectado pela primeira linha', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('data,descricao,valor\n01/01/2026,"Loja, Centro","10,00"')).toBe(',');
  });
  it('data da exportação no nome do arquivo do Itaú', () => {
    expect(exportDateFromName('Extrato_Conta_Corrente-010820261221.txt')).toBe('2026-08-01');
    expect(exportDateFromName('extrato.txt')).toBeNull();
  });
});

describe('extrato da conta corrente do Itaú (TXT)', () => {
  const src = txt('Extrato_Conta_Corrente-010820261221.txt');
  it('reconhece o formato e lê as 138 linhas', () => {
    const p = normalize(src, { ref: '2026-08-01' });
    expect(p.format).toBe('itau-cc-txt');
    expect(p.lines).toHaveLength(138);
    expect(p.skipped).toHaveLength(0);
    expect(p.lines[0]).toMatchObject({ date: '2026-09-01', description: 'PIX TRANSF ANDERSO P' });
  });
  it('linhas depois da data de exportação entram como previsto; o resto como realizado', () => {
    const { rows } = prepare(base({ sources: [src] }));
    expect(rows).toHaveLength(138);
    for (const r of rows) expect(r.status).toBe(r.date > '2026-08-01' ? 'planned' : 'posted');
    expect(rows.filter(r => r.status === 'planned').length).toBeGreaterThan(0);
  });
  it('linhas idênticas legítimas no mesmo arquivo não se fundem', () => {
    const { rows } = prepare(base({ sources: [src] }));
    const dda = rows.filter(r => r.date === '2026-08-10' && r.description === 'DDA PAG TIT');
    expect(dda.length).toBeGreaterThanOrEqual(2);
    expect(dda.every(r => r.include)).toBe(true);
  });
  it('devolução pareada (DEV PAG BOL + PAG BOLETO no mesmo dia) fica fora dos totais', () => {
    const { rows } = prepare(base({ sources: [src] }));
    const pairs = rows.filter(r => r.refund);
    expect(pairs.length).toBeGreaterThanOrEqual(6);
    expect(pairs.every(r => r.excluded)).toBe(true);
    expect(pairs.reduce((s, r) => s + r.amount_minor, 0)).toBe(0);
  });
  it('categorias sugeridas pelas palavras-chave do extrato', () => {
    const { rows } = prepare(base({ sources: [src] }));
    const cat = (re: RegExp) => rows.find(r => re.test(r.description))!;
    expect(cat(/^ITAU MC/)).toMatchObject({ category_id: 'cat_sys_transf', subcategory_id: 'cat_sys_transf_cartao' });
    expect(cat(/^PERS BLACK/)).toMatchObject({ subcategory_id: 'cat_sys_transf_cartao' });
    expect(cat(/^FOLHA PAGAMENTO/)).toMatchObject({ subcategory_id: 'cat_sys_receita_salario' });
    expect(cat(/^FINANC IMOBILIARIO/)).toMatchObject({ subcategory_id: 'cat_sys_casa_financiamento' });
    expect(cat(/^CONTRB PGBL/)).toMatchObject({ subcategory_id: 'cat_sys_invest_pgbl' });
    expect(cat(/^DA PMSP/)).toMatchObject({ subcategory_id: 'cat_sys_casa_iptu' });
    expect(cat(/^DDA PAG TIT/)).toMatchObject({ category_id: 'cat_sys_outros' });
  });
  it('reimportar o mesmo arquivo: zero novos', () => {
    const first = save(prepare(base({ sources: [src] })).rows);
    expect(first.created).toBe(138);
    const again = prepare(base({ sources: [src], existing: first.creates }));
    expect(again.rows.filter(r => r.include)).toHaveLength(0);
    expect(save(again.rows)).toMatchObject({ created: 0, ignoredDup: 138 });
  });
  it('extrato que se sobrepõe ao anterior: só o que é novo vem marcado', () => {
    const all = src.text.split('\n').filter(Boolean);
    const older = fromText(all.slice(40).join('\n'), 'antigo.txt');
    const first = save(prepare(base({ sources: [older] })).rows);
    const res = prepare(base({ sources: [src], existing: first.creates }));
    expect(res.rows.filter(r => r.include)).toHaveLength(40);
  });
  it('dois arquivos sobrepostos na mesma importação também não duplicam', () => {
    const all = src.text.split('\n').filter(Boolean);
    const a = fromText(all.slice(0, 80).join('\n'), 'a.txt'), b = fromText(all.slice(60).join('\n'), 'b.txt');
    const res = prepare(base({ sources: [a, b] }));
    expect(res.rows.filter(r => r.include)).toHaveLength(138);
  });
});

describe('fatura do cartão do Itaú (XLSX)', async () => {
  const src = await xlsx('fatura-cartao.xlsx');
  it('lê vencimento, total impresso e final do cartão do cabeçalho', () => {
    const h = hintsFor([src], '2026-08-10');
    expect(h).toMatchObject({ cardHint: true, dueDate: '2026-08-06', last4: '1234', printedTotal_minor: 1034690 });
  });
  it('compras viram negativas, "Pagamento Efetuado" é ignorado e o total confere com o impresso', () => {
    const res = prepare(base({ sources: [src], isCard: true, dueDate: '2026-08-06', today: '2026-08-10' }));
    expect(res.ignored.map(l => l.description)).toEqual(['Pagamento Efetuado']);
    expect(res.rows).toHaveLength(74);
    expect(res.total_minor).toBe(res.printedTotal_minor);
    expect(res.rows.filter(r => /^Desc Antecipa/.test(r.description)).every(r => r.amount_minor > 0)).toBe(true);
    expect(res.rows.filter(r => r.amount_minor < 0).length).toBeGreaterThan(60);
    expect(res.rows.every(r => r.status === 'posted')).toBe(true);
  });
  it('caso 4: parcela antiga (mais de 40 dias antes do vencimento) usa o vencimento, com "(orig. …)"', () => {
    const { rows } = prepare(base({ sources: [src], isCard: true, dueDate: '2026-08-06' }));
    const old = rows.find(r => r.description.startsWith('Amazon Prime Br'))!;
    expect(old.date).toBe('2026-08-06');
    expect(old.purchase_date).toBe('2025-11-02');
    expect(old.description).toBe('Amazon Prime Br (parcela 09/12) (orig. 02/11/2025)');
    expect(old.installment).toEqual({ number: 9, total: 12 });
    const recent = rows.find(r => r.description.startsWith('Mr Cheney'))!;
    expect(recent.date).toBe('2026-07-26');
    expect(recent.purchase_date).toBeUndefined();
    for (const r of rows) if (r.purchase_date) expect(r.date).toBe('2026-08-06');
  });
  it('reimportar a mesma fatura: nada duplica', () => {
    const first = save(prepare(base({ sources: [src], isCard: true, dueDate: '2026-08-06' })).rows);
    const again = prepare(base({ sources: [src], isCard: true, dueDate: '2026-08-06', existing: first.creates }));
    expect(again.rows.every(r => !r.include)).toBe(true);
  });
});

describe('caso 3: fatura colada (15 linhas)', () => {
  const src = txt('fatura-colada.txt');
  it('cada linha mantém a própria data, pagamento ignorado e total = compras − créditos', () => {
    const h = hintsFor([src], '2026-12-07');
    expect(h.dueDate).toBe('2026-12-10');
    expect(h.cardHint).toBe(true);
    const res = prepare(base({ sources: [src], isCard: true, dueDate: '2026-12-10' }));
    expect(res.rows).toHaveLength(14);
    expect(res.ignored).toHaveLength(1);
    expect(res.rows.find(r => r.description === 'UBER *TRIP')!.date).toBe('2026-11-07');
    expect(res.rows.find(r => r.description === 'PADARIA DO BAIRRO')!.date).toBe('2026-11-08');
    expect(res.rows.find(r => r.description.startsWith('LOJA DE ROUPAS'))!.description).toBe('LOJA DE ROUPAS (parcela 03/10)');
    expect(res.rows.find(r => r.description.startsWith('ESTORNO'))!.amount_minor).toBe(4500);
    const purchases = 5490 + 2390 + 1850 + 31247 + 3990 + 22000 + 10000 + 6732 + 7200 + 115000 + 999 + 2500 + 4990;
    expect(res.total_minor).toBe(purchases - 4500);
    expect(res.rows.find(r => r.description.startsWith('CURSO ONLINE'))!.description).toBe('CURSO ONLINE (parcela 08/12) (orig. 12/04/2026)');
  });
  it('texto livre (sem colunas, ou em blocos) também é lido', () => {
    const res = prepare(base({ sources: [txt('fatura-texto-livre.txt')], isCard: true, dueDate: '2026-12-10' }));
    expect(res.rows.map(r => [r.date, r.description, r.amount_minor])).toEqual([
      ['2026-11-06', 'IFOOD *RESTAURANTE', -5490],
      ['2026-11-07', 'UBER *TRIP', -2390],
      ['2026-11-14', 'LOJA DE ROUPAS (parcela 03/10)', -10000],
      ['2026-11-15', 'ESTORNO LOJA X', 4500],
    ]);
    expect(res.total_minor).toBe(13380);
  });
  it('500 linhas coladas são lidas rapidamente', () => {
    const big = Array.from({ length: 500 }, (_, i) => `${String(1 + (i % 28)).padStart(2, '0')}/11/2026\tLOJA ${i}\t\tR$ ${i + 1},00`).join('\n');
    const t0 = performance.now();
    const res = prepare(base({ sources: [fromText(`data\tlançamento\tparcelamento\tvalor\n${big}`)], isCard: true, dueDate: '2026-12-10' }));
    expect(res.rows).toHaveLength(500);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('duplicidade e previsto (6.3)', () => {
  it('caso 6: linha que já existe como previsto promove o previsto (mesmo id), sem duplicar', () => {
    const planned = tx({ id: 'tx_PLAN00001', status: 'planned', posted_date: '2026-11-15', description: 'NETFLIX.COM', amount_minor: -3990, category_id: 'cat_sys_assinaturas' });
    const res = prepare(base({ sources: [fromText('14/11/2026;NETFLIX.COM;-39,90')], existing: [planned] }));
    expect(res.rows[0]).toMatchObject({ include: true, status: 'posted', category_id: 'cat_sys_assinaturas' });
    expect(res.rows[0].match?.kind).toBe('planned');
    const c = save(res.rows);
    expect(c).toMatchObject({ created: 0, promoted: 1 });
    expect(c.promotes[0]).toMatchObject({ id: 'tx_PLAN00001', status: 'posted', posted_date: '2026-11-14' });
  });
  it('igual e parecido vêm desmarcados; marcar à mão importa', () => {
    const existing = [
      tx({ posted_date: '2026-11-10', description: 'UBER *TRIP', amount_minor: -2390 }),
      tx({ posted_date: '2026-11-11', description: 'PADARIA PAO QUENTE', amount_minor: -1850 }),
    ];
    const res = prepare(base({ sources: [fromText('10/11/2026;UBER *TRIP;-23,90\n13/11/2026;PADARIA PAO QUENTE LTDA;-18,50\n13/11/2026;OUTRA COISA;-18,50')], existing }));
    expect(res.rows.map(r => [r.match?.kind ?? null, r.include])).toEqual([['equal', false], ['similar', false], [null, true]]);
    res.rows[1].include = true;
    expect(save(res.rows)).toMatchObject({ created: 2, ignoredDup: 1 });
  });
  it('contagem: dois existentes iguais cobrem só duas de três linhas iguais', () => {
    const e = [1, 2].map(() => tx({ posted_date: '2026-08-10', description: 'DDA PAG TIT', amount_minor: -15500 }));
    const m = matchLines([1, 2, 3].map(() => ({ date: '2026-08-10', description: 'DDA PAG TIT', amount_minor: -15500 })), e, ACC);
    expect(m.map(x => x?.kind ?? null)).toEqual(['equal', 'equal', null]);
  });
  it('outra conta não conta como duplicidade', () => {
    const e = [tx({ account_id: 'acc_outra0001', description: 'UBER', amount_minor: -100 })];
    expect(matchLines([{ date: '2026-11-10', description: 'UBER', amount_minor: -100 }], e, ACC)).toEqual([null]);
  });
  it('limpeza: previsto de período encerrado ou com realizado equivalente sai; o futuro fica', () => {
    const old = tx({ status: 'planned', posted_date: '2026-09-10', description: 'ALUGUEL' });
    const covered = tx({ status: 'planned', posted_date: '2026-12-01', description: 'NETFLIX.COM', amount_minor: -3990 });
    const real = tx({ status: 'posted', posted_date: '2026-12-02', description: 'NETFLIX.COM', amount_minor: -3990 });
    const future = tx({ status: 'planned', posted_date: '2027-01-15', description: 'IPTU' });
    expect(stalePlanned([old, covered, real, future], DEFAULT_CALENDAR, '2026-12-07').map(t => t.id).sort()).toEqual([old.id, covered.id].sort());
  });
});

describe('categorização pelo histórico', () => {
  it('o histórico vence a palavra-chave, com o motivo', () => {
    const h = buildHistory([tx({ description: 'UBER *TRIP 12/11', posted_date: '2026-11-12', category_id: 'cat_sys_lazer', updated_at: '2026-11-12T00:00:00Z' })]);
    const s = suggestCategory('UBER *TRIP 03/12', h, DEFAULT_CATEGORIES);
    expect(s).toMatchObject({ category_id: 'cat_sys_lazer', source: 'history' });
    expect(s.reason).toBe('como em UBER *TRIP 12/11 12/11');
    expect(suggestCategory('UBER *EATS', h, DEFAULT_CATEGORIES)).toMatchObject({ subcategory_id: 'cat_sys_transporte_app', source: 'keyword' });
    expect(suggestCategory('ALGO QUE NAO SEI', h, DEFAULT_CATEGORIES)).toMatchObject({ category_id: 'cat_sys_outros', source: 'fallback' });
  });
  it('normalização e similaridade', () => {
    expect(normDesc('PIX TRANSF ANDERSO01/08')).toBe('pix transf anderso');
    expect(normDesc('Loja Ç (parcela 03/10) (orig. 01/02/2026)')).toBe('loja c');
    expect(similarity('PADARIA PAO QUENTE', 'PADARIA PAO QUENTE LTDA')).toBeGreaterThan(0.8);
    expect(similarity('UBER', 'NETFLIX')).toBeLessThan(0.3);
  });
  it('pagamento da fatura reconhecido (texto e apelidos da subcategoria)', () => {
    expect(isCardPayment('PAGAMENTO EFETUADO')).toBe(true);
    expect(isCardPayment('Pagamento Débito Automático')).toBe(true);
    expect(isCardPayment('Pagto Fatura Cartão')).toBe(true);
    expect(isCardPayment('Mercado')).toBe(false);
    expect(applyCardRules([{ date: '2026-11-01', description: 'X', description_raw: 'X', amount_minor: 100, source: 's' }], '2026-12-10').lines[0].amount_minor).toBe(-100);
  });
});

describe('fatura do cartão do Itaú (PDF, duas colunas)', async () => {
  const { pdfLines, columnSplit } = await import('../../src/import/pdf');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const bytes = new Uint8Array(readFileSync(path.join(FIX, 'fatura-cartao.pdf')));
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  const pages: import('../../src/import/pdf').PdfPage[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const c = await page.getTextContent();
    pages.push({ width: page.getViewport({ scale: 1 }).width, items: (c.items as { str?: string; transform: number[]; width: number }[]).filter(i => i.str?.trim()).map(i => ({ s: i.str!, x: i.transform[4], y: i.transform[5], w: i.width })) });
  }
  const expected = readFileSync(path.join(FIX, 'fatura-cartao-pdf.txt'), 'utf8').trim();
  const src: Source = { name: 'fatura-cartao.pdf', kind: 'pdf', text: expected, rows: expected.split('\n').map(l => l.split('\t')) };
  const due = '2026-08-06';

  it('separa as colunas: cada compra numa linha, na ordem do texto da fixture', () => {
    const lines = pdfLines(pages);
    const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
    expect(lines.map(flat)).toEqual(expected.split('\n').map(flat));
    expect(lines.some(l => (l.match(/(^|\s)\d{2}\/\d{2}\s/g) ?? []).length > 1 && /,\d{2}.*,\d{2}/.test(l))).toBe(false);
  });
  it('página de uma coluna (valores alinhados à direita) não é dividida', () => {
    const items = Array.from({ length: 12 }, (_, i) => [
      { s: `${String(i + 1).padStart(2, '0')}/11`, x: 40, y: 700 - i * 10, w: 18 },
      { s: `LOJA ${i}`, x: 70, y: 700 - i * 10, w: 40 },
      { s: `${i + 1}0,00`, x: 400, y: 700 - i * 10, w: 20 },
    ]).flat();
    expect(columnSplit({ width: 595, items })).toBeNull();
  });
  it('lê vencimento, total impresso e final do cartão', () => {
    expect(hintsFor([src], '2026-12-07')).toMatchObject({ cardHint: true, dueDate: due, printedTotal_minor: 1034690, last4: '1234', formats: ['itau-fatura-pdf'] });
  });
  it('74 lançamentos da fatura (total confere) e 20 parcelas das próximas faturas como previsto, fora do total', () => {
    const res = prepare(base({ sources: [src], isCard: true, dueDate: due }));
    const now = res.rows.filter(r => !r.future), fut = res.rows.filter(r => r.future);
    expect(now).toHaveLength(74);
    expect(fut).toHaveLength(20);
    expect(res.total_minor).toBe(res.printedTotal_minor);
    expect(res.skipped).toEqual([]);
    expect(now.every(r => r.status === 'posted')).toBe(true);
    expect(fut.every(r => r.status === 'planned' && r.date === '2026-09-06' && r.include)).toBe(true);
    const amazon = now.find(r => r.description.startsWith('AMAZON PRIME BR'))!;
    expect(amazon).toMatchObject({ date: due, purchase_date: '2025-11-02', description: 'AMAZON PRIME BR (parcela 09/12) (orig. 02/11/2025)', installment: { number: 9, total: 12 } });
    expect(fut.find(r => r.description.startsWith('AMAZON PRIME BR'))!.description).toBe('AMAZON PRIME BR (parcela 10/12) (orig. 02/11/2025)');
    expect(now.find(r => r.description === 'SHOPEE *SHPSTECNOL (parcela 02/03) (orig. 06/06/2026)')).toBeTruthy();
    expect(now.find(r => r.description.startsWith('SHOPEE *SHPSTECNOLOGIA'))!.amount_minor).toBeGreaterThan(0);
    expect(now.find(r => r.description.startsWith('TRACKEFIELD'))).toMatchObject({ category_id: 'cat_sys_vestuario', reason: 'categoria do Itaú "VESTUÁRIO"' });
  });
  it('mesma fatura em XLSX e depois em PDF: nada da fatura atual duplica; só as parcelas futuras entram', async () => {
    const x = await xlsx('fatura-cartao.xlsx');
    const first = save(prepare(base({ sources: [x], isCard: true, dueDate: due })).rows);
    const res = prepare(base({ sources: [src], isCard: true, dueDate: due, existing: first.creates }));
    expect(res.rows.filter(r => r.include && !r.future)).toEqual([]);
    expect(res.rows.filter(r => r.include && r.future)).toHaveLength(20);
  });
  it('a fatura seguinte promove a parcela prevista (mesmo id), sem duplicar', () => {
    const first = save(prepare(base({ sources: [src], isCard: true, dueDate: due })).rows);
    const planned = first.creates.find(t => t.status === 'planned' && t.description.startsWith('AMAZON PRIME BR'))!;
    const next = fromText('Lançamentos: compras e saques\nDATA\tESTABELECIMENTO\tVALOR EM R$\n02/11\tAMAZON PRIME BR\t10/12\t13,73\nTotal dos lançamentos atuais\t13,73\nVALOR EM R$', 'fatura-setembro.pdf');
    const res = prepare(base({ sources: [next], isCard: true, dueDate: '2026-09-06', existing: first.creates }));
    expect(res.rows[0].match).toMatchObject({ kind: 'planned', tx: { id: planned.id } });
    expect(save(res.rows)).toMatchObject({ created: 0, promoted: 1 });
  });
  it('data sem ano em fatura nunca passa do vencimento', () => {
    expect(parseDate('02/11', '2026-08-06', '2026-08-11')).toBe('2025-11-02');
    expect(parseDate('29/07', '2026-08-06', '2026-08-11')).toBe('2026-07-29');
    expect(parseDate('10/08', '2026-08-06', '2026-08-11')).toBe('2026-08-10');
  });
});

describe('fatura (6.4): a importação liga os lançamentos e soma a parte', () => {
  const due = '2026-08-06';
  const pdfSrc = (): Source => { const s = readFileSync(path.join(FIX, 'fatura-cartao-pdf.txt'), 'utf8').trim(); return { name: 'fatura-cartao.pdf', kind: 'pdf', text: s, rows: s.split('\n').map(l => l.split('\t')) }; };
  const ctx = { accountId: ACC, ownerId: 'usr_teste0001', now: '2026-12-07T12:00:00.000Z', invoiceId: 'ivc_teste0001' };

  it('fatura XLSX: os 74 ligados à fatura e a parte = total impresso', async () => {
    const res = commit(prepare(base({ sources: [await xlsx('fatura-cartao.xlsx')], isCard: true, dueDate: due })).rows, ctx);
    expect(res.creates.filter(x => x.invoice_id === 'ivc_teste0001')).toHaveLength(74);
    expect(res.invoice_minor).toBe(1034690);
    expect(res.links).toEqual([]);
  });
  it('PDF: as parcelas das próximas faturas (previsto) não entram na fatura atual', () => {
    const res = commit(prepare(base({ sources: [pdfSrc()], isCard: true, dueDate: due })).rows, ctx);
    expect(res.creates.filter(x => x.status === 'planned').every(x => !x.invoice_id)).toBe(true);
    expect(res.invoice_minor).toBe(1034690);
  });
  it('reimportar a mesma fatura já ligada não soma nada', async () => {
    const first = commit(prepare(base({ sources: [await xlsx('fatura-cartao.xlsx')], isCard: true, dueDate: due })).rows, ctx);
    const again = commit(prepare(base({ sources: [pdfSrc()], isCard: true, dueDate: due, existing: first.creates })).rows, ctx);
    expect(again.links).toEqual([]);
    expect(again.invoice_minor).toBe(0);
  });
  it('fatura importada antes da v2.4 (sem fatura): reimportar liga os lançamentos existentes e cria a parte', async () => {
    const old = save(prepare(base({ sources: [await xlsx('fatura-cartao.xlsx')], isCard: true, dueDate: due })).rows);
    expect(old.creates.every(x => !x.invoice_id)).toBe(true);
    const again = commit(prepare(base({ sources: [await xlsx('fatura-cartao.xlsx')], isCard: true, dueDate: due, existing: old.creates })).rows, ctx);
    expect(again.creates).toEqual([]);
    expect(again.links).toHaveLength(74);
    expect(again.links.every(x => x.invoice_id === 'ivc_teste0001')).toBe(true);
    expect(again.invoice_minor).toBe(1034690);
  });
  it('extrato de conta corrente não liga nada a fatura', () => {
    const src = fromText(readFileSync(path.join(FIX, 'Extrato_Conta_Corrente-010820261221.txt'), 'latin1'), 'Extrato_Conta_Corrente-010820261221.txt');
    const res = commit(prepare(base({ sources: [src] })).rows, { ...ctx, invoiceId: undefined });
    expect(res.creates.some(x => x.invoice_id)).toBe(false);
    expect(res.invoice_minor).toBe(0);
  });
});
