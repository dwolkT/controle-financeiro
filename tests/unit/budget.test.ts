import { describe, expect, it } from 'vitest';
import { budgetFor, budgeted, emptyBudget, historyAverage, plannedTotals, repeatBudget, setLine } from '../../src/domain/budget';
import { compare } from '../../src/domain/compare';
import { DEFAULT_CATEGORIES, indexCategories } from '../../src/domain/categories';
import { DEFAULT_CALENDAR } from '../../src/domain/periods';
import type { Budget, Calendar, Transaction } from '../../src/domain/types';

const NOW = '2026-12-07T12:00:00.000Z';
const idx = indexCategories(DEFAULT_CATEGORIES);
const C = 'cat_sys_';
const sub = (parent: string) => DEFAULT_CATEGORIES.find(c => c.parent_id === `${C}${parent}`)!.id;
let seq = 0;
const tx = (p: Partial<Transaction>): Transaction => ({ id: `tx_${String(++seq).padStart(8, '0')}`, account_id: 'acc_cc000001', posted_date: '2026-11-10', description: 'X', amount_minor: -100, status: 'posted', category_id: `${C}outros`, ...p });

describe('orçamento (6.6)', () => {
  const b0 = emptyBudget(2026, NOW);
  const b = setLine(setLine(setLine(setLine(b0, `${C}casa`, null, 300000, NOW), `${C}casa`, sub('casa'), 50000, NOW),
    `${C}receita`, null, 2000000, NOW), `${C}educacao`, null, 400000, NOW, { '01': 900000 });

  it('categoria = a própria linha + as das subcategorias; exceção por mês; sem linha = null', () => {
    const plan = budgeted(b, '2026-06');
    expect(plan(`${C}casa`, null)).toBe(350000);
    expect(plan(`${C}casa`, sub('casa'))).toBe(50000);
    expect(plan(`${C}lazer`, null)).toBeNull();
    expect(budgeted(b, '2026-01')(`${C}educacao`, null)).toBe(900000);
    expect(budgeted(b, '2026-02')(`${C}educacao`, null)).toBe(400000);
  });
  it('totais planejados e saldo planejado', () => {
    expect(plannedTotals(b, '2026-06', idx)).toEqual({ income: 2000000, expense: 750000, investment: 0, balance: 1250000 });
    expect(plannedTotals(b, '2026-01', idx)!.expense).toBe(1250000);
  });
  it('linha zerada sem exceção sai; a chave categoria+subcategoria não repete', () => {
    const z = setLine(b, `${C}casa`, null, 0, NOW);
    expect(z.lines.some(l => l.category_id === `${C}casa` && !l.subcategory_id)).toBe(false);
    expect(setLine(b, `${C}casa`, null, 310000, NOW).lines.filter(l => l.category_id === `${C}casa` && !l.subcategory_id)).toHaveLength(1);
    expect(setLine(b, `${C}educacao`, null, 0, NOW).lines.find(l => l.category_id === `${C}educacao`)).toMatchObject({ monthly_minor: 0, month_overrides: { '01': 900000 } });
  });
  it('15.3: ano sem orçamento fica sem orçamento (não usa outro ano)', () => {
    expect(budgetFor([b], 2027)).toBeUndefined();
    expect(budgeted(budgetFor([b], 2027), '2027-01')(`${C}casa`, null)).toBeNull();
    expect(plannedTotals(undefined, '2027-01', idx)).toBeNull();
    expect(budgetFor([{ ...b, status: 'draft' }], 2026)).toBeUndefined();
    expect(budgetFor([{ ...b, deleted_at: NOW }], 2026)).toBeUndefined();
  });
  it('Repetir ano anterior com reajuste: linhas e exceções reajustadas, derived_from registrado', () => {
    const r = repeatBudget(b, 2027, 4.5, NOW);
    expect(r).toMatchObject({ year: 2027, status: 'active', derived_from: { budget_id: b.id, year: 2026, adjustment_pct: 4.5 } });
    expect(r.id).not.toBe(b.id);
    expect(budgeted(r, '2027-06')(`${C}casa`, null)).toBe(313500 + 52250);
    expect(budgeted(r, '2027-01')(`${C}educacao`, null)).toBe(940500);
    expect(b.lines.find(l => l.category_id === `${C}casa` && !l.subcategory_id)!.monthly_minor).toBe(300000);   // origem intacta
  });
  it('média realizada dos 12 períodos anteriores', () => {
    const txs = [tx({ posted_date: '2026-10-10', category_id: `${C}casa`, subcategory_id: sub('casa'), amount_minor: -120000 }),
      tx({ posted_date: '2026-11-10', category_id: `${C}casa`, amount_minor: -120000 }),
      tx({ posted_date: '2026-12-10', category_id: `${C}casa`, amount_minor: -999999 }),        // período de referência: fora
      tx({ posted_date: '2026-11-10', category_id: `${C}casa`, amount_minor: -999999, status: 'planned' })];
    const avg = historyAverage(txs, idx, DEFAULT_CALENDAR, '2026-12');
    expect(avg.get(`${C}casa`)).toBe(20000);
    expect(avg.get(`${C}casa/${sub('casa')}`)).toBe(10000);
  });
});

describe('Comparativo (6.5.1)', () => {
  const COM_EXCECAO: Calendar = { rule: { start_day: 27, start_in: 'previous_month' }, overrides: [{ key: '2026-12', label: 'Dez/2026', start: '2026-11-27', end: '2026-12-29' }] };

  it('caso de ouro 2: o anterior de 2027-01 é 2026-12, com as datas da exceção, e o Comparativo usa essas datas', () => {
    const txs = [tx({ posted_date: '2026-12-29', category_id: `${C}casa`, amount_minor: -10000 }),    // último dia da exceção: 2026-12
      tx({ posted_date: '2026-12-30', category_id: `${C}casa`, amount_minor: -25000 }),                // 2027-01
      tx({ posted_date: '2026-11-27', category_id: `${C}casa`, amount_minor: -5000 })];                // 1º dia da exceção: 2026-12
    const c = compare(txs, DEFAULT_CATEGORIES, idx, COM_EXCECAO, '2027-01');
    expect(c.prevKey).toBe('2026-12');
    expect(c.prevRange).toEqual({ start: '2026-11-27', end: '2026-12-29' });
    expect(c.range).toEqual({ start: '2026-12-30', end: '2027-01-26' });
    const casa = c.blocks.find(b => b.kind === 'expense')!.lines.find(l => l.id === `${C}casa`)!;
    expect(casa).toMatchObject({ cur: 25000, prev: 15000, variation: 10000 });
  });

  it('com Investimentos (líquido), planejado do ano de referência e saldo', () => {
    const inv = DEFAULT_CATEGORIES.find(c => c.kind === 'investment' && !c.parent_id)!.id;
    const txs = [
      tx({ posted_date: '2026-11-05', category_id: `${C}receita`, amount_minor: 2000000 }),
      tx({ posted_date: '2026-11-06', category_id: `${C}casa`, amount_minor: -500000 }),
      tx({ posted_date: '2026-11-07', category_id: inv, amount_minor: -300000 }),     // aporte
      tx({ posted_date: '2026-11-08', category_id: inv, amount_minor: 100000 }),      // resgate abate
      tx({ posted_date: '2026-10-05', category_id: `${C}receita`, amount_minor: 1800000 }),
      tx({ posted_date: '2026-10-07', category_id: inv, amount_minor: -100000 }),
      tx({ posted_date: '2026-11-09', category_id: `${C}casa`, amount_minor: -99999, excluded: true }),
    ];
    const b: Budget = setLine(setLine(emptyBudget(2026, NOW), `${C}casa`, null, 450000, NOW), inv, null, 250000, NOW);
    const c = compare(txs, DEFAULT_CATEGORIES, idx, DEFAULT_CALENDAR, '2026-11', budgeted(b, '2026-11'));
    const by = Object.fromEntries(c.blocks.map(x => [x.kind, x]));
    expect(by.investment).toMatchObject({ cur: 200000, prev: 100000, variation: 100000, planned: 250000 });
    expect(by.expense).toMatchObject({ cur: 500000, prev: 0, planned: 450000 });
    expect(by.income).toMatchObject({ cur: 2000000, prev: 1800000, planned: null });
    expect(c.balance).toEqual({ cur: 1300000, prev: 1700000, planned: -700000, variation: -400000 });
  });
});
