import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, indexCategories, isShared, kindOf } from '../../src/domain/categories';
import { totals } from '../../src/domain/flows';
import { bulkDelete, bulkMove, bulkShared, filterTx, setCategory, sortTx } from '../../src/domain/transactions';
import { breakdown, trend } from '../../src/domain/dashboard';
import { DEFAULT_CALENDAR } from '../../src/domain/periods';
import { newId } from '../../src/domain/ids';
import type { Transaction } from '../../src/domain/types';

const idx = indexCategories(DEFAULT_CATEGORIES);
const NOW = '2026-12-06T10:00:00Z';
let n = 0;
const tx = (p: Partial<Transaction>): Transaction => ({
  id: `tx_TEST${String(++n).padStart(6, '0')}`, account_id: 'acc_itaucc01', posted_date: '2026-11-10', description: 'x',
  amount_minor: -1000, status: 'posted', category_id: 'cat_sys_aliment', ...p,
});

describe('6.2 fluxos e totais', () => {
  it('caso de ouro 8: aporte R$ 1.500 e resgate R$ 400 → investido líquido R$ 1.100; saldo desconta R$ 1.100', () => {
    const t = totals([
      tx({ category_id: 'cat_sys_receita', amount_minor: 1_000_000 }),
      tx({ category_id: 'cat_sys_casa', amount_minor: -200_000 }),
      tx({ category_id: 'cat_sys_invest', subcategory_id: 'cat_sys_invest_pgbl', amount_minor: -150_000 }),
      tx({ category_id: 'cat_sys_invest', subcategory_id: 'cat_sys_invest_pgbl', amount_minor: 40_000 }),
    ], idx);
    expect(t.investedNet).toBe(110_000);
    expect(t.balance).toBe(1_000_000 - 200_000 - 110_000);
  });

  it('transferências ficam à parte; excluído e apagado ficam fora de tudo (6.2.4, 6.2.5)', () => {
    const t = totals([
      tx({ category_id: 'cat_sys_transf', subcategory_id: 'cat_sys_transf_cartao', amount_minor: -1_456_216 }),
      tx({ amount_minor: -5000, excluded: true }),
      tx({ amount_minor: -7000, deleted_at: NOW }),
      tx({ amount_minor: -3000 }),
      tx({ amount_minor: 500 }),               // estorno abate a despesa
    ], idx);
    expect(t).toMatchObject({ income: 0, expense: 2500, transfer: -1_456_216, balance: -2500 });
  });

  it('tipo vem do kind da categoria, nunca do sinal (princípio 4); subcategoria herda', () => {
    expect(kindOf('cat_sys_receita', idx)).toBe('income');
    expect(kindOf('cat_sys_invest_cripto', idx)).toBe('investment');
    // receita com valor negativo (estorno) continua receita
    expect(totals([tx({ category_id: 'cat_sys_receita', amount_minor: -100 })], idx).income).toBe(-100);
  });

  it('previsto entra no total e é contado (6.2.6)', () => {
    expect(totals([tx({ status: 'planned' }), tx({})], idx)).toMatchObject({ expense: 2000, plannedCount: 1 });
  });
});

describe('decisões da seção 15 na taxonomia padrão', () => {
  it('resgate não existe em Receita; Família é despesa; só Casa e Educação são comuns', () => {
    expect(DEFAULT_CATEGORIES.some(c => c.parent_id === 'cat_sys_receita' && /resgate/i.test(c.name))).toBe(false);
    expect(kindOf('cat_sys_familia_mesada', idx)).toBe('expense');
    expect(DEFAULT_CATEGORIES.filter(c => c.shared_by_default).map(c => c.id).sort()).toEqual(['cat_sys_casa', 'cat_sys_educacao']);
    expect(DEFAULT_CATEGORIES.filter(c => c.parent_id === 'cat_sys_invest').map(c => c.name)).toEqual(['PGBL', 'Renda Fixa', 'Renda Variável', 'Cripto']);
  });
});

describe('6.7.1 despesa comum', () => {
  it('regra da categoria, regra da subcategoria e marcação manual prevalecendo', () => {
    expect(isShared(tx({ category_id: 'cat_sys_casa' }), idx)).toBe(true);
    expect(isShared(tx({}), idx)).toBe(false);
    const cats = indexCategories([...DEFAULT_CATEGORIES.filter(c => c.id !== 'cat_sys_casa_diarista'),
      { id: 'cat_sys_casa_diarista', key: 'diarista', name: 'Diarista', parent_id: 'cat_sys_casa', shared_by_default: false }]);
    expect(isShared(tx({ category_id: 'cat_sys_casa', subcategory_id: 'cat_sys_casa_diarista' }), cats)).toBe(false);
    expect(isShared(tx({ category_id: 'cat_sys_casa', shared: { is_shared: false, source: 'manual' } }), idx)).toBe(false);
    expect(isShared(tx({ shared: { is_shared: true, source: 'manual' } }), idx)).toBe(true);
  });
});

describe('lançamentos', () => {
  it('caso de ouro 7: alterar a categoria de dois lançamentos seguidos altera os dois, cada um pelo seu id', () => {
    const a = tx({ description: 'Mercado', amount_minor: -1000 });
    const b = tx({ description: 'Mercado', amount_minor: -1000 });   // mesmo conteúdo: no app antigo, mesmo id
    expect(a.id).not.toBe(b.id);
    const a2 = setCategory(a, 'cat_sys_casa', 'cat_sys_casa_iptu', idx, NOW);
    const b2 = setCategory(b, 'cat_sys_lazer', null, idx, NOW);
    expect([a2.id, a2.category_id, a2.subcategory_id]).toEqual([a.id, 'cat_sys_casa', 'cat_sys_casa_iptu']);
    expect([b2.id, b2.category_id, b2.subcategory_id]).toEqual([b.id, 'cat_sys_lazer', undefined]);
    // subcategoria de outra categoria é descartada
    expect(setCategory(a, 'cat_sys_lazer', 'cat_sys_casa_iptu', idx, NOW).subcategory_id).toBeUndefined();
    expect(new Set(Array.from({ length: 1000 }, () => newId('tx'))).size).toBe(1000);
  });

  it('caso de ouro 10: mover 5, excluir 3 e marcar 4 como despesa comum', () => {
    const list = Array.from({ length: 12 }, () => tx({}));
    const ids = (from: number, k: number) => new Set(list.slice(from, from + k).map(t => t.id));
    const moved = bulkMove(list, ids(0, 5), 'acc_nubank01', NOW);
    expect(moved).toHaveLength(5);
    expect(moved.every(t => t.account_id === 'acc_nubank01' && t.updated_at === NOW)).toBe(true);
    const deleted = bulkDelete(list, ids(5, 3), NOW);
    expect(deleted.map(t => t.deleted_at)).toEqual([NOW, NOW, NOW]);
    const shared = bulkShared(list, ids(8, 4), true, NOW);
    expect(shared.map(t => isShared(t, idx))).toEqual([true, true, true, true]);
    expect(bulkShared(shared, ids(8, 4), false, NOW).every(t => !isShared(t, idx))).toBe(true);
    // excluídos somem da lista filtrada
    const after = list.map(t => deleted.find(d => d.id === t.id) ?? t);
    expect(filterTx(after, {}, idx, DEFAULT_CALENDAR)).toHaveLength(9);
  });

  it('filtros e ordenação', () => {
    const list = [tx({ description: 'Pão de Açúcar', posted_date: '2026-11-27', amount_minor: -500 }), tx({ description: 'Feira', category_id: 'cat_sys_casa' }), tx({ description: 'Padaria', account_id: 'acc_x0000001' })];
    expect(filterTx(list, { search: 'acucar' }, idx, DEFAULT_CALENDAR).map(t => t.description)).toEqual(['Pão de Açúcar']);
    expect(filterTx(list, { period: '2026-12' }, idx, DEFAULT_CALENDAR)).toHaveLength(1);     // 27/11 é dezembro
    expect(filterTx(list, { onlyShared: true }, idx, DEFAULT_CALENDAR).map(t => t.description)).toEqual(['Feira']);
    expect(filterTx(list, { accountId: 'acc_x0000001' }, idx, DEFAULT_CALENDAR)).toHaveLength(1);
    expect(sortTx(list, 'amount', 'asc', idx)[0].amount_minor).toBe(-1000);
  });
});

describe('painel', () => {
  it('quebra por categoria com subcategorias e previsto', () => {
    const b = breakdown([
      tx({ category_id: 'cat_sys_casa', subcategory_id: 'cat_sys_casa_iptu', amount_minor: -52000 }),
      tx({ category_id: 'cat_sys_casa', amount_minor: -1000, status: 'planned' }),
      tx({ category_id: 'cat_sys_receita', amount_minor: 900000 }),
      tx({ category_id: 'cat_sys_transf', amount_minor: -10 }),
    ], DEFAULT_CATEGORIES, idx);
    expect(b.expense[0]).toMatchObject({ id: 'cat_sys_casa', actual: 53000, plannedOnly: 1000 });
    expect(b.expense[0].subs.map(s => [s.name, s.actual])).toEqual([['IPTU', 52000], ['Sem subcategoria', 1000]]);
    expect(b.income[0].actual).toBe(900000);
    expect(b.investment).toEqual([]);
  });

  it('tendência segue o calendário e separa o previsto', () => {
    const tr = trend([tx({ posted_date: '2026-11-27', amount_minor: -100 }), tx({ posted_date: '2026-12-01', amount_minor: -50, status: 'planned' })], idx, DEFAULT_CALENDAR, '2026-12', 3);
    expect(tr.map(p => p.key)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(tr[2]).toMatchObject({ expense: 100, expensePlanned: 150 });
  });
});
