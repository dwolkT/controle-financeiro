import { describe, expect, it } from 'vitest';
import { addPart, findInvoice, invoiceView, linkPayment, paymentCandidates, setTotal } from '../../src/domain/invoices';
import { DEFAULT_CATEGORIES } from '../../src/domain/categories';
import type { Account, Invoice, Transaction } from '../../src/domain/types';

const NOW = '2026-12-07T12:00:00.000Z';
const CARD = 'acc_black00001', CC = 'acc_itaucc0001', CARD2 = 'acc_latam00001';
const ACCS: Account[] = [
  { id: CARD, name: 'Black', type: 'credit_card', owner_user_id: 'usr_a' },
  { id: CARD2, name: 'Latam', type: 'credit_card', owner_user_id: 'usr_a' },
  { id: CC, name: 'Itaú CC', type: 'checking', owner_user_id: 'usr_a' },
];
let seq = 0;
const tx = (p: Partial<Transaction>): Transaction => ({ id: `tx_${String(++seq).padStart(8, '0')}`, account_id: CC, posted_date: '2026-08-06', description: 'X', amount_minor: -100, status: 'posted', category_id: 'cat_sys_outros', ...p });
const part = (amount_minor: number, batch_id: string) => ({ amount_minor, batch_id, source_file: `${batch_id}.xlsx`, imported_at: NOW });

describe('faturas (6.4)', () => {
  it('caso de ouro 5: duas partes da mesma fatura somam; editar o total marca total_manual', () => {
    const a = addPart(undefined, { accountId: CARD, due: '2026-08-06', part: part(600000, 'bat_1'), now: NOW });
    expect(a).toMatchObject({ account_id: CARD, due_date: '2026-08-06', total_minor: 600000, parts: [{ amount_minor: 600000 }] });
    expect(a.total_manual).toBeUndefined();
    const b = addPart(findInvoice([a], CARD, '2026-08-06'), { accountId: CARD, due: '2026-08-06', part: part(434690, 'bat_2'), now: NOW });
    expect(b.id).toBe(a.id);
    expect(b.parts).toHaveLength(2);
    expect(b.total_minor).toBe(1034690);
    const m = setTotal(b, 1034000, NOW);
    expect(m).toMatchObject({ total_manual: true, total_minor: 1034000 });
    // com total à mão, nova parte entra em parts mas não mexe no total
    const c = addPart(m, { accountId: CARD, due: '2026-08-06', part: part(10000, 'bat_3'), now: NOW });
    expect(c).toMatchObject({ total_manual: true, total_minor: 1034000 });
    expect(c.parts).toHaveLength(3);
    expect(setTotal(c, null, NOW)).toMatchObject({ total_manual: false, total_minor: 1044690 });
  });
  it('outro cartão ou outro vencimento é outra fatura', () => {
    const a = addPart(undefined, { accountId: CARD, due: '2026-08-06', part: part(100, 'bat_1'), now: NOW });
    expect(findInvoice([a], CARD2, '2026-08-06')).toBeUndefined();
    expect(findInvoice([a], CARD, '2026-09-06')).toBeUndefined();
    expect(findInvoice([{ ...a, deleted_at: NOW }], CARD, '2026-08-06')).toBeUndefined();
  });
  it('parte zerada não entra em parts', () => {
    expect(addPart(undefined, { accountId: CARD, due: '2026-08-06', part: part(0, 'bat_1'), now: NOW }).parts).toEqual([]);
  });
});

describe('Conciliação (6.5)', () => {
  const inv: Invoice = { id: 'ivc_00000001', account_id: CARD, due_date: '2026-08-06', total_minor: 500019, parts: [] };

  it('estado: sem pagamento, conferida (|dif| < R$ 1,00) e divergente', () => {
    const pay = tx({ amount_minor: -500000, description: 'ITAU BLACK 0000-0000' });
    const m = new Map([[pay.id, pay]]);
    expect(invoiceView(inv, m)).toMatchObject({ state: 'unpaid', paid_minor: null });
    const linked = linkPayment(inv, pay.id, NOW);
    expect(invoiceView(linked, m)).toMatchObject({ state: 'ok', paid_minor: 500000, diff_minor: -19 });
    expect(invoiceView({ ...linked, total_minor: 500099 }, m)).toMatchObject({ state: 'ok', diff_minor: -99 });
    expect(invoiceView({ ...linked, total_minor: 500100 }, m)).toMatchObject({ state: 'diverge', diff_minor: -100 });
    expect(invoiceView({ ...linked, total_minor: 500101 }, m).state).toBe('diverge');
    expect(invoiceView(linkPayment(linked, null, NOW), m).state).toBe('unpaid');
    expect(invoiceView(linked, new Map([[pay.id, { ...pay, deleted_at: NOW }]]))).toMatchObject({ state: 'unpaid', missingPayment: true });
  });

  it('caso de ouro 9: inclui "Pagamento Débito Automático" e a subcategoria "Pagto Cartão de Crédito" em Transferências; exclui cartões; valor igual primeiro', () => {
    const debAuto = tx({ description: 'Pagamento Débito Automático', amount_minor: -120000, posted_date: '2026-08-06' });
    const sub = tx({ description: 'ITAU BLACK 0000-0000', category_id: 'cat_sys_transf', subcategory_id: 'cat_sys_transf_cartao', amount_minor: -500019, posted_date: '2026-08-04' });
    const efetuado = tx({ description: 'PAGAMENTO EFETUADO', amount_minor: -50000, posted_date: '2026-08-07' });
    const noCard = tx({ account_id: CARD, description: 'Pagamento Efetuado', amount_minor: -500019 });          // no próprio cartão: fora
    const income = tx({ description: 'Pagamento Débito Automático', amount_minor: 500019 });                    // entrada: fora
    const other = tx({ description: 'SUPERMERCADO', amount_minor: -500019 });                                   // sem cara de pagamento: fora
    const res = paymentCandidates(inv, [debAuto, sub, efetuado, noCard, income, other], ACCS, DEFAULT_CATEGORIES, [inv]);
    expect(res.map(x => x.id)).toEqual([sub.id, debAuto.id, efetuado.id]);
  });

  it('um pagamento não fica vinculado a duas faturas', () => {
    const pay = tx({ description: 'Pagamento Débito Automático', amount_minor: -500019 });
    const other: Invoice = { id: 'ivc_00000002', account_id: CARD2, due_date: '2026-08-10', total_minor: 500019, payment: { transaction_id: pay.id } };
    expect(paymentCandidates(inv, [pay], ACCS, DEFAULT_CATEGORIES, [inv, other])).toEqual([]);
    expect(paymentCandidates(other, [pay], ACCS, DEFAULT_CATEGORIES, [inv, other]).map(x => x.id)).toEqual([pay.id]);
    expect(paymentCandidates(inv, [pay], ACCS, DEFAULT_CATEGORIES, [inv, { ...other, deleted_at: NOW }]).map(x => x.id)).toEqual([pay.id]);
  });
});

describe('Conciliação: débito agendado', () => {
  it('o pagamento previsto (débito automático agendado) também é candidato', () => {
    const inv: Invoice = { id: 'ivc_00000009', account_id: CARD, due_date: '2026-08-06', total_minor: 763201 };
    const planned = tx({ description: 'PERS BLACK 8066-1218', category_id: 'cat_sys_transf', subcategory_id: 'cat_sys_transf_cartao', amount_minor: -763201, status: 'planned' });
    const excluded = tx({ description: 'Pagamento Efetuado', amount_minor: -763201, excluded: true });
    expect(paymentCandidates(inv, [planned, excluded], ACCS, DEFAULT_CATEGORIES, [inv]).map(x => x.id)).toEqual([planned.id]);
  });
});

it('Conciliação: no empate de data, vem antes o pagamento que cita o nome do cartão', () => {
  const inv: Invoice = { id: 'ivc_00000010', account_id: CARD, due_date: '2026-08-06', total_minor: 1 };
  const mc = tx({ id: 'tx_00000000', description: 'ITAU MC 9977-4624', category_id: 'cat_sys_transf', subcategory_id: 'cat_sys_transf_cartao', amount_minor: -500 });
  const black = tx({ id: 'tx_zzzzzzzz', description: 'PERS BLACK 8066-1218', category_id: 'cat_sys_transf', subcategory_id: 'cat_sys_transf_cartao', amount_minor: -700 });
  expect(paymentCandidates(inv, [mc, black], ACCS, DEFAULT_CATEGORIES, [inv]).map(x => x.id)).toEqual([black.id, mc.id]);
});
