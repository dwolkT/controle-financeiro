import { describe, expect, it } from 'vitest';
import { applyAdjustment, buildPlan, defaultShares, evenShares, itemAnnual, mapCategory, mapTransactions, newHousehold, projectionPeriods, projectItems, refreshPlan, renameUser, settleAnnual, settleMonthly } from '../../src/domain/common';
import { DEFAULT_CATEGORIES } from '../../src/domain/categories';
import { DEFAULT_CALENDAR } from '../../src/domain/periods';
import type { Category, Household, Plan, PlanItem, Transaction } from '../../src/domain/types';

const NOW = '2026-12-11T12:00:00.000Z';
const D = 'usr_diana0001', R = 'usr_renato001';
const H: Household = { id: 'hh_casa00001', name: 'Casa', members: [{ user_id: D, display_name: 'Diana' }, { user_id: R, display_name: 'Renato' }] };
const item = (p: Partial<PlanItem>): PlanItem => ({ id: `pit_${Math.random().toString(36).slice(2, 10)}`, label: 'X', monthly_minor: 0, ...p });
const plan = (items: PlanItem[]): Plan => ({ id: 'plan_0000001', household_id: H.id, year: 2027, status: 'active', participants: evenShares([D, R]), items });
let seq = 0;
const tx = (p: Partial<Transaction>): Transaction => ({ id: `tx_${String(++seq).padStart(8, '0')}`, account_id: 'acc_x0000001', posted_date: '2026-10-10', description: 'X', amount_minor: -100, status: 'posted', category_id: 'cat_sys_casa', ...p });

describe('acerto de Pix (6.7.5)', () => {
  it('caso de ouro 11: IPTU 520 (Renato) e Escola 3.100 (Diana), 50/50 → Renato faz Pix de R$ 1.290,00 por mês (R$ 15.480,00 no ano)', () => {
    const p = plan([item({ label: 'IPTU', monthly_minor: 52000, payer_user_id: R }), item({ label: 'Escola', monthly_minor: 310000, payer_user_id: D })]);
    const m = settleMonthly(p);
    expect(m.total).toBe(362000);
    expect(m.members).toEqual([{ user_id: D, share: 181000, paid: 310000, balance: -129000 }, { user_id: R, share: 181000, paid: 52000, balance: 129000 }]);
    expect(m.pix).toEqual([{ from: R, to: D, amount: 129000 }]);
    expect(settleAnnual(p).pix).toEqual([{ from: R, to: D, amount: 1548000 }]);
  });
  it('item sem pagador fica fora do acerto e é sinalizado', () => {
    const p = plan([item({ label: 'IPTU', monthly_minor: 52000, payer_user_id: R }), item({ label: 'Escola', monthly_minor: 310000, payer_user_id: D }), item({ label: 'Luz', monthly_minor: 40000, payer_user_id: null })]);
    const m = settleMonthly(p);
    expect(m.pix).toEqual([{ from: R, to: D, amount: 129000 }]);
    expect(m.unassigned.map(i => i.label)).toEqual(['Luz']);
    expect(m.unassigned_total).toBe(40000);
  });
  it('divisão própria do item: financiamento 70/30', () => {
    const p = plan([item({ label: 'Financiamento', monthly_minor: 100000, payer_user_id: D, share_override: [{ user_id: D, share_pct: 30 }, { user_id: R, share_pct: 70 }] })]);
    expect(settleMonthly(p).pix).toEqual([{ from: R, to: D, amount: 70000 }]);
  });
  it('exceção por mês entra no anual', () => {
    const i = item({ monthly_minor: 100000, month_overrides: { '01': 300000 } });
    expect(itemAnnual(i)).toBe(1400000);
  });
  it('três participantes: cada devedor paga o credor', () => {
    const X = 'usr_terceiro1';
    const p: Plan = { ...plan([item({ monthly_minor: 300000, payer_user_id: D })]), participants: evenShares([D, R, X]) };
    expect(evenShares([D, R, X]).reduce((s, x) => s + x.share_pct, 0)).toBeCloseTo(100);
    const pix = settleMonthly(p).pix;
    expect(pix.map(x => x.to)).toEqual([D, D]);
    expect(pix.reduce((s, x) => s + x.amount, 0)).toBe(199980);   // Diana: parte 33,34% = 1.000,20
  });
});

describe('projeção do plano (6.7.3)', () => {
  // referência 2027-01 → 6 períodos fechados: 2026-07 .. 2026-12
  it('usa os 6 períodos fechados antes do de referência', () => {
    expect(projectionPeriods('2027-01', DEFAULT_CALENDAR)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  });
  it('média de todos os participantes, só despesas comuns; pagador = quem mais pagou', () => {
    const iptu = 'cat_sys_casa_iptu';
    const mine = [tx({ subcategory_id: iptu, amount_minor: -120000, posted_date: '2026-08-10' }), tx({ category_id: 'cat_sys_lazer', amount_minor: -999999 }),
      tx({ subcategory_id: iptu, amount_minor: -999999, posted_date: '2026-05-10' }),                                     // antes da janela
      tx({ category_id: 'cat_sys_lazer', amount_minor: -60000, shared: { is_shared: true, source: 'manual' } })];        // marcado à mão
    const his = [tx({ subcategory_id: iptu, amount_minor: -240000, posted_date: '2026-09-10' }), tx({ subcategory_id: iptu, amount_minor: -1, excluded: true })];
    const items = projectItems([{ user_id: D, transactions: mine }, { user_id: R, transactions: his }], DEFAULT_CATEGORIES, DEFAULT_CALENDAR, '2027-01');
    expect(items).toEqual([
      { category_id: 'cat_sys_casa', subcategory_id: iptu, label: 'Casa · IPTU', history_avg_minor: 60000, payer_user_id: R },
      { category_id: 'cat_sys_lazer', subcategory_id: null, label: 'Lazer', history_avg_minor: 10000, payer_user_id: D },
    ]);
    const p = buildPlan(H, 2027, items, { from: '2026-07', to: '2026-12', months: 6 }, 10, NOW);
    expect(p).toMatchObject({ household_id: H.id, year: 2027, status: 'active', participants: [{ user_id: D, share_pct: 50 }, { user_id: R, share_pct: 50 }],
      basis: { method: 'history_average', months: 6, from: '2026-07', to: '2026-12', adjustment_pct: 10 } });
    expect(p.items.map(i => i.monthly_minor)).toEqual([66000, 11000]);
    // reajuste geral não mexe em item editado nem manual
    const edited = { ...p, items: [{ ...p.items[0], edited: true, monthly_minor: 70000 }, p.items[1], item({ origin: 'manual', label: 'Escola - reajuste', monthly_minor: 20000 })] };
    expect(applyAdjustment(edited, 0, NOW).items.map(i => i.monthly_minor)).toEqual([70000, 10000, 20000]);
    // recalcular médias mantém pagador e edições e acrescenta item novo
    const r = refreshPlan(edited, [{ ...items[1], history_avg_minor: 20000 }, { category_id: 'cat_sys_educacao', subcategory_id: null, label: 'Educação', history_avg_minor: 300000, payer_user_id: D }], { from: '2026-08', to: '2027-01', months: 6 }, NOW);
    expect(r.items.map(i => [i.label, i.monthly_minor, i.payer_user_id ?? null])).toEqual([['Casa · IPTU', 70000, R], ['Lazer', 22000, D], ['Escola - reajuste', 20000, null], ['Educação', 330000, D]]);
  });
});

describe('casa e mapeamento (6.9.4, 11.4)', () => {
  it('casa nova comigo e divisão padrão igual', () => {
    const h = newHousehold({ user_id: D, display_name: 'Diana' }, NOW);
    expect(h.members).toEqual([{ user_id: D, display_name: 'Diana', joined_at: NOW }]);
    expect(defaultShares(H)).toEqual([{ user_id: D, share_pct: 50 }, { user_id: R, share_pct: 50 }]);
    expect(defaultShares({ ...H, members: [{ ...H.members[0], default_share_pct: 60 }, { ...H.members[1], default_share_pct: 40 }] })[0].share_pct).toBe(60);
  });
  it('trocar o id de uma pessoa (login ou ligar o arquivo) acompanha casa e planos', () => {
    const p = plan([item({ payer_user_id: 'usr_provis01', share_override: [{ user_id: 'usr_provis01', share_pct: 70 }, { user_id: D, share_pct: 30 }] })]);
    const h: Household = { ...H, members: [H.members[0], { user_id: 'usr_provis01', display_name: 'Renato' }] };
    const r = renameUser(h, [{ ...p, participants: evenShares([D, 'usr_provis01']) }], 'usr_provis01', R, NOW);
    expect(r.household!.members.map(m => m.user_id)).toEqual([D, R]);
    expect(r.plans[0].participants.map(s => s.user_id)).toEqual([D, R]);
    expect(r.plans[0].items[0]).toMatchObject({ payer_user_id: R, share_override: [{ user_id: R }, { user_id: D }] });
  });
  it('categoria da outra pessoa: id, key, nome/alias; sem par vai para Outros guardando o nome', () => {
    const theirs: Category[] = [
      { id: 'cat_sys_casa', key: 'casa', name: 'Casa', parent_id: null },
      { id: 'cat_usr_r00001', key: 'educacao', name: 'Estudos', parent_id: null },
      { id: 'cat_usr_r00002', key: 'xyz', name: 'lazer', parent_id: null },
      { id: 'cat_usr_r00003', key: 'pets', name: 'Pets', parent_id: null },
    ];
    expect(theirs.map(c => mapCategory(c, DEFAULT_CATEGORIES).id)).toEqual(['cat_sys_casa', 'cat_sys_educacao', 'cat_sys_lazer', 'cat_sys_outros']);
    const out = mapTransactions({ user_id: R, categories: theirs, transactions: [tx({ category_id: 'cat_usr_r00003' })] }, DEFAULT_CATEGORIES);
    expect(out[0]).toMatchObject({ category_id: 'cat_sys_outros', notes: 'categoria original: Pets' });
  });
});

describe('arquivo da casa (11.3, 6.9.3)', async () => {
  const { makeHouseholdFile, readHouseholdFile } = await import('../../src/storage/householdFile');
  const txs = [tx({ subcategory_id: 'cat_sys_casa_iptu', amount_minor: -52000 }), tx({ category_id: 'cat_sys_lazer', amount_minor: -9999 }),
    tx({ category_id: 'cat_sys_lazer', amount_minor: -3000, shared: { is_shared: true, source: 'manual' } }),
    tx({ category_id: 'cat_sys_casa', amount_minor: -1, deleted_at: NOW }), tx({ category_id: 'cat_sys_casa', amount_minor: -2, excluded: true })];
  const f = makeHouseholdFile({ owner: { user_id: R, display_name: 'Renato' }, household: H, transactions: txs, categories: DEFAULT_CATEGORIES, now: NOW, appVersion: '2.6.0' });

  it('leva só as despesas comuns, como household, e as categorias que elas usam', () => {
    const out = f.envelopes[0].transactions as Transaction[];
    expect(out.map(t => t.amount_minor)).toEqual([-52000, -3000]);
    expect(out.every(t => t.visibility === 'household')).toBe(true);
    expect(f.envelopes.every(e => e.scope === 'household_only')).toBe(true);
    expect((f.envelopes[1].categories as Category[]).map(c => c.id).sort()).toEqual(['cat_sys_casa', 'cat_sys_casa_iptu', 'cat_sys_lazer']);
  });
  it('ida e volta valida pelo schema e mantém o dono', () => {
    const r = readHouseholdFile(JSON.parse(JSON.stringify(f)));
    expect(r.owner).toEqual({ user_id: R, display_name: 'Renato' });
    expect(r.transactions).toHaveLength(2);
    expect(r.household?.id).toBe(H.id);
  });
  it('envelope solto sem household_only: só entra o que é household', () => {
    const env = { ...f.envelopes[0], scope: 'all', transactions: [{ ...txs[0], visibility: 'household' }, { ...txs[1], visibility: 'private' }] };
    expect(readHouseholdFile(env).transactions).toHaveLength(1);
  });
  it('recusa arquivo estranho ou fora do padrão', () => {
    expect(() => readHouseholdFile({ foo: 1 })).toThrow(/arquivo da casa/);
    expect(() => readHouseholdFile({ ...f, envelopes: [{ ...f.envelopes[0], transactions: [{ id: 'x' }] }] })).toThrow(/padrão/);
  });
});
