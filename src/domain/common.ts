// 6.7 Despesas comuns: casa, projeção anual (plans), divisão, quem paga direto e acerto de Pix.
// Totais, partes e acertos são derivados e nunca gravados (schema, seção 9).
import type { Calendar, Category, Household, Id, Member, PeriodKey, Plan, PlanItem, Share, Timestamp, Transaction } from './types';
import { alive } from './types';
import { newId } from './ids';
import { indexCategories, isShared, kindOf, FALLBACK_CATEGORY, type CatIndex } from './categories';
import { counts } from './flows';
import { lastPeriods, previousPeriod, txPeriod } from './periods';
import { normText } from './transactions';

export const PROJECTION_MONTHS = 6;

/** Dados de uma pessoa da casa: os meus ou os importados de outra pessoa (nunca misturados, 6.9.1). */
export interface MemberData { user_id: Id; transactions: Transaction[]; categories: Category[] }

/** Casa nova só comigo (a outra pessoa entra ao ser adicionada ou ao importar o arquivo dela). */
export function newHousehold(me: { user_id: Id; display_name: string }, now: Timestamp): Household {
  return { id: newId('hh'), name: 'Casa', members: [{ user_id: me.user_id, display_name: me.display_name || 'Eu', joined_at: now }], created_at: now, updated_at: now };
}

/** Divisão padrão: default_share_pct de todos ou partes iguais (somando 100). */
export function defaultShares(h: Household): Share[] {
  const ms = h.members;
  if (ms.length && ms.every(m => m.default_share_pct != null)) return ms.map(m => ({ user_id: m.user_id, share_pct: m.default_share_pct! }));
  return evenShares(ms.map(m => m.user_id));
}
export function evenShares(ids: Id[]): Share[] {
  const base = Math.floor(10000 / ids.length) / 100;
  return ids.map((user_id, i) => ({ user_id, share_pct: i === 0 ? Math.round((100 - base * (ids.length - 1)) * 100) / 100 : base }));
}
export const sharesOk = (s: Share[]) => s.length > 0 && Math.abs(s.reduce((a, x) => a + x.share_pct, 0) - 100) < 0.01 && s.every(x => x.share_pct >= 0);

/** Troca um user_id na casa e nos planos (login com a conta Microsoft, ou ligar o arquivo importado a uma pessoa já cadastrada). */
export function renameUser(h: Household | undefined, plans: Plan[], from: Id, to: Id, now: Timestamp) {
  const sw = (id: Id | null | undefined) => (id === from ? to : id);
  const house = h && h.members.some(m => m.user_id === from)
    ? { ...h, members: h.members.filter(m => m.user_id !== to).map(m => (m.user_id === from ? { ...m, user_id: to } : m)), updated_at: now } : h;
  const changed = plans.filter(p => p.participants.some(s => s.user_id === from) || p.items.some(i => i.payer_user_id === from || i.share_override?.some(s => s.user_id === from)))
    .map(p => ({
      ...p, updated_at: now,
      participants: p.participants.map(s => ({ ...s, user_id: sw(s.user_id)! })),
      items: p.items.map(i => ({ ...i, ...(i.payer_user_id !== undefined ? { payer_user_id: sw(i.payer_user_id) ?? null } : {}), ...(i.share_override ? { share_override: i.share_override.map(s => ({ ...s, user_id: sw(s.user_id)! })) } : {}) })),
    }));
  return { household: house, plans: changed };
}

/** 6.9.4: categoria da outra pessoa → minha, por id, depois key, depois aliases ou nome. Sem par: "Outros". */
export function mapCategory(theirs: Category | undefined, mine: Category[]): { id: Id; matched: boolean } {
  if (!theirs) return { id: FALLBACK_CATEGORY, matched: false };
  const live = mine.filter(alive);
  const byId = live.find(c => c.id === theirs.id);
  if (byId) return { id: byId.id, matched: true };
  const sameLevel = (c: Category) => (c.parent_id == null) === (theirs.parent_id == null);
  const byKey = live.find(c => sameLevel(c) && c.key === theirs.key);
  if (byKey) return { id: byKey.id, matched: true };
  const n = normText(theirs.name);
  const byAlias = live.find(c => sameLevel(c) && (normText(c.name) === n || (c.aliases ?? []).some(a => normText(a) === n)));
  return byAlias ? { id: byAlias.id, matched: true } : { id: FALLBACK_CATEGORY, matched: false };
}

/** Lançamentos de outra pessoa com as categorias trazidas para a minha taxonomia (o nome original fica em notes). */
export function mapTransactions(other: MemberData, mine: Category[]): Transaction[] {
  const theirs = indexCategories(other.categories);
  return other.transactions.map(t => {
    const c = mapCategory(theirs.get(t.category_id), mine);
    const s = t.subcategory_id ? mapCategory(theirs.get(t.subcategory_id), mine) : null;
    const sub = s?.matched && s.id !== c.id ? s.id : null;
    const lost = !c.matched ? theirs.get(t.category_id)?.name : undefined;
    return { ...t, category_id: c.id, subcategory_id: sub, ...(lost ? { notes: [t.notes, `categoria original: ${lost}`].filter(Boolean).join(' · ') } : {}) };
  });
}

/** Os 6 períodos fechados antes do período de referência (6.7.3). */
export const projectionPeriods = (ref: PeriodKey, cal: Calendar, n = PROJECTION_MONTHS) => lastPeriods(previousPeriod(ref, cal), n, cal);

export interface ProjectedItem { category_id: Id; subcategory_id: Id | null; label: string; history_avg_minor: number; payer_user_id: Id | null }

/**
 * 6.7.3: média mensal dos últimos 6 períodos fechados, por categoria e subcategoria, de todos os lançamentos
 * comuns (despesa) de todos os participantes. O pagador sugerido é quem mais pagou o item no período.
 */
export function projectItems(sets: { user_id: Id; transactions: Transaction[] }[], cats: Category[], cal: Calendar, ref: PeriodKey, n = PROJECTION_MONTHS): ProjectedItem[] {
  const idx: CatIndex = indexCategories(cats);
  const keys = new Set(projectionPeriods(ref, cal, n));
  const acc = new Map<string, { cat: Id; sub: Id | null; total: number; by: Map<Id, number> }>();
  for (const s of sets) for (const t of s.transactions) {
    if (!counts(t) || t.status === 'planned' || !isShared(t, idx) || kindOf(t.category_id, idx) !== 'expense' || !keys.has(txPeriod(t, cal))) continue;
    const sub = t.subcategory_id && idx.get(t.subcategory_id)?.parent_id === t.category_id ? t.subcategory_id : null;
    const k = `${t.category_id}/${sub ?? ''}`;
    const e = acc.get(k) ?? { cat: t.category_id, sub, total: 0, by: new Map() };
    e.total -= t.amount_minor;
    e.by.set(s.user_id, (e.by.get(s.user_id) ?? 0) - t.amount_minor);
    acc.set(k, e);
  }
  const out: ProjectedItem[] = [];
  for (const e of acc.values()) {
    const avg = Math.round(e.total / n);
    if (avg <= 0) continue;
    const payer = [...e.by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const c = idx.get(e.cat), sc = e.sub ? idx.get(e.sub) : undefined;
    out.push({ category_id: e.cat, subcategory_id: e.sub, label: sc ? `${c?.name ?? ''} · ${sc.name}` : c?.name ?? 'Outros', history_avg_minor: avg, payer_user_id: payer });
  }
  return out.sort((a, b) => b.history_avg_minor - a.history_avg_minor);
}

const adj = (v: number, pct: number) => Math.max(0, Math.round(v * (1 + pct / 100)));

/** Novo plano do ano a partir da projeção, com reajuste geral opcional. */
export function buildPlan(h: Household, year: number, items: ProjectedItem[], basis: { from: PeriodKey; to: PeriodKey; months: number }, pct: number, now: Timestamp): Plan {
  return {
    id: newId('plan'), household_id: h.id, name: 'Base', year, status: 'active',
    basis: { method: 'history_average', months: basis.months, from: basis.from, to: basis.to, adjustment_pct: pct },
    participants: defaultShares(h),
    items: items.map(i => ({ id: newId('pit'), label: i.label, origin: 'history', category_id: i.category_id, subcategory_id: i.subcategory_id,
      history_avg_minor: i.history_avg_minor, monthly_minor: adj(i.history_avg_minor, pct), edited: false, payer_user_id: i.payer_user_id })),
    created_at: now, updated_at: now,
  };
}

/** Reajuste geral: recalcula os itens da média que não foram editados à mão. */
export function applyAdjustment(p: Plan, pct: number, now: Timestamp): Plan {
  return {
    ...p, basis: { ...(p.basis ?? {}), adjustment_pct: pct }, updated_at: now,
    items: p.items.map(i => (i.origin === 'manual' || i.edited || i.history_avg_minor == null ? i : { ...i, monthly_minor: adj(i.history_avg_minor, pct) })),
  };
}

/** Recalcular as médias: atualiza os itens da média (mantém pagador, divisão e edições) e acrescenta categorias novas. */
export function refreshPlan(p: Plan, items: ProjectedItem[], basis: { from: PeriodKey; to: PeriodKey; months: number }, now: Timestamp): Plan {
  const pct = p.basis?.adjustment_pct ?? 0;
  const key = (c?: Id, s?: Id | null) => `${c}/${s ?? ''}`;
  const fresh = new Map(items.map(i => [key(i.category_id, i.subcategory_id), i]));
  const kept: PlanItem[] = p.items.map(i => {
    const f = i.origin === 'manual' ? undefined : fresh.get(key(i.category_id, i.subcategory_id));
    if (i.origin === 'manual') return i;
    fresh.delete(key(i.category_id, i.subcategory_id));
    const avg = f?.history_avg_minor ?? 0;
    return { ...i, history_avg_minor: avg, monthly_minor: i.edited ? i.monthly_minor : adj(avg, pct) };
  });
  const added: PlanItem[] = [...fresh.values()].map(i => ({ id: newId('pit'), label: i.label, origin: 'history', category_id: i.category_id, subcategory_id: i.subcategory_id,
    history_avg_minor: i.history_avg_minor, monthly_minor: adj(i.history_avg_minor, pct), edited: false, payer_user_id: i.payer_user_id }));
  return { ...p, basis: { method: 'history_average', months: basis.months, from: basis.from, to: basis.to, adjustment_pct: pct }, items: [...kept, ...added], updated_at: now };
}

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
/** Valor do item no ano: 12 meses, com as exceções por mês. */
export const itemAnnual = (i: PlanItem) => MONTHS.reduce((s, m) => s + (i.month_overrides?.[m] ?? i.monthly_minor), 0);

export interface MemberSettle { user_id: Id; share: number; paid: number; balance: number }
export interface Pix { from: Id; to: Id; amount: number }
export interface Settlement {
  total: number; members: MemberSettle[]; pix: Pix[];
  unassigned: PlanItem[]; unassigned_total: number;
}

function settleWith(p: Plan, value: (i: PlanItem) => number): Settlement {
  const ids = p.participants.map(s => s.user_id);
  const share = new Map<Id, number>(ids.map(id => [id, 0])), paid = new Map<Id, number>(ids.map(id => [id, 0]));
  const unassigned: PlanItem[] = [];
  let total = 0, unassignedTotal = 0;
  for (const i of p.items) {
    const v = value(i);
    if (!i.payer_user_id || !ids.includes(i.payer_user_id)) { unassigned.push(i); unassignedTotal += v; continue; }   // 6.7.5: fora do acerto
    total += v;
    paid.set(i.payer_user_id, paid.get(i.payer_user_id)! + v);
    const shares = i.share_override && sharesOk(i.share_override) ? i.share_override : p.participants;
    for (const s of shares) if (share.has(s.user_id)) share.set(s.user_id, share.get(s.user_id)! + v * s.share_pct / 100);
  }
  const members = ids.map(id => { const sh = Math.round(share.get(id)!); return { user_id: id, share: sh, paid: paid.get(id)!, balance: sh - paid.get(id)! }; });
  // 6.7.5: saldo positivo faz Pix para saldo negativo (guloso: maior devedor paga o maior credor)
  const debt = members.filter(m => m.balance > 0).map(m => ({ id: m.user_id, v: m.balance })).sort((a, b) => b.v - a.v);
  const cred = members.filter(m => m.balance < 0).map(m => ({ id: m.user_id, v: -m.balance })).sort((a, b) => b.v - a.v);
  const pix: Pix[] = [];
  for (const d of debt) for (const c of cred) {
    if (!d.v) break;
    const x = Math.min(d.v, c.v);
    if (x > 0) { pix.push({ from: d.id, to: c.id, amount: x }); d.v -= x; c.v -= x; }
  }
  return { total, members, pix, unassigned, unassigned_total: unassignedTotal };
}

/** 6.7.5: acerto mensal (valor mensal de cada item) e anual (12 meses com exceções). */
export const settleMonthly = (p: Plan) => settleWith(p, i => i.monthly_minor);
export const settleAnnual = (p: Plan) => settleWith(p, itemAnnual);

export const activePlan = (plans: Plan[], householdId: Id | undefined, year: number) =>
  plans.find(p => alive(p) && p.household_id === householdId && p.year === year && p.status === 'active');

export const memberName = (h: Household | undefined, id: Id | null | undefined) => h?.members.find((m: Member) => m.user_id === id)?.display_name ?? '—';
