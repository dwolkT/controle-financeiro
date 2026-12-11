// Estado do app: signals alimentados pelo repositório local. Toda gravação passa pelo repositório
// (validação + retentativa) e só depois atualiza a tela; se falhar, a tela continua com o dado anterior.
import { batch, computed, signal } from '@preact/signals';
import type { Account, Budget, Calendar, Category, Household, Id, Invoice, PeriodKey, Plan, Transaction } from '../domain/types';
import { alive } from '../domain/types';
import { DEFAULT_CATEGORIES, indexCategories, missingDefaults } from '../domain/categories';
import { currentPeriod, DEFAULT_CALENDAR } from '../domain/periods';
import { newId, nowIso } from '../domain/ids';
import { today } from '../domain/dates';
import { stalePlanned } from '../domain/cleanup';
import { budgetFor } from '../domain/budget';
import { IdbRepository, type OtherData, type Profile, type Repository, type Settings, type StoreName, type Stores } from '../storage/repository';
import { t } from '../i18n/pt-BR';

export type Tab = 'dashboard' | 'planning' | 'compare' | 'reconcile' | 'common' | 'categories' | 'accounts' | 'periods' | 'export';
export const TABS: Tab[] = ['dashboard', 'planning', 'compare', 'reconcile', 'common', 'categories', 'accounts', 'periods', 'export'];
export const SOON_TABS: Partial<Record<Tab, 2 | 3 | 4 | 5>> = {};

export let repo: Repository;

export const ready = signal(false);
export const loadError = signal<string | null>(null);
export const transactions = signal<Transaction[]>([]);
export const accounts = signal<Account[]>([]);
export const categories = signal<Category[]>([]);
export const invoices = signal<Invoice[]>([]);
export const budgets = signal<Budget[]>([]);
export const plans = signal<Plan[]>([]);
export const household = signal<Household | undefined>(undefined);
/** Dados importados de outras pessoas da casa: separados dos meus (6.9.1). */
export const others = signal<OtherData[]>([]);
export const calendar = signal<Calendar>(DEFAULT_CALENDAR);
export const profile = signal<Profile>({ user_id: 'usr_local', display_name: '' });
export const settings = signal<Settings>({});

export const catIndex = computed(() => indexCategories(categories.value));
export const liveAccounts = computed(() => accounts.value.filter(alive));
export const liveCategories = computed(() => categories.value.filter(alive));
/** 6.6.4 / 15.3: o orçamento ativo do ano do período selecionado (sem ativo, nenhum). */
export const periodBudget = computed(() => budgetFor(budgets.value, Number(period.value.slice(0, 4))));
export const accName = computed(() => new Map(accounts.value.map(a => [a.id, a.name])));

const TAB_KEY = 'cf.tab';
const initialTab = (): Tab => {
  const h = location.hash.slice(1) as Tab;
  if (TABS.includes(h)) return h;
  try { const s = sessionStorage.getItem(TAB_KEY) as Tab; if (TABS.includes(s)) return s; } catch { /* sem storage */ }
  return 'dashboard';
};
export const tab = signal<Tab>(initialTab());
export function goTab(next: Tab) {
  tab.value = next;
  try { sessionStorage.setItem(TAB_KEY, next); } catch { /* sem storage */ }
  history.replaceState(null, '', `#${next}`);
}
export const period = signal<PeriodKey>(currentPeriod(DEFAULT_CALENDAR));

// ---------- tema ----------
export type Theme = 'light' | 'dark';
export const theme = signal<Theme>((document.documentElement.dataset.theme as Theme) || 'light');
export function setTheme(next: Theme) {
  theme.value = next;
  document.documentElement.dataset.theme = next;
  document.documentElement.style.background = '';
  try { localStorage.setItem('cf.theme', next); } catch { /* sem storage */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#161A22' : '#2455C3');
}

// ---------- avisos (toast) ----------
export interface Toast { id: number; text: string; kind?: 'error'; undo?: () => void | Promise<void> }
export const toasts = signal<Toast[]>([]);
let toastSeq = 0;
export function toast(text: string, opts: { undo?: Toast['undo']; kind?: 'error'; ms?: number } = {}) {
  const id = ++toastSeq;
  toasts.value = [...toasts.value.slice(-2), { id, text, kind: opts.kind, undo: opts.undo }];
  setTimeout(() => dismissToast(id), opts.ms ?? (opts.undo ? 8000 : opts.kind === 'error' ? 9000 : 4000));
}
export const dismissToast = (id: number) => { toasts.value = toasts.value.filter(x => x.id !== id); };
export const toastError = (e: unknown) => toast((e as Error)?.message || t.err.generic, { kind: 'error' });

// ---------- gravação ----------
/** Chamado depois de cada gravação local (a sincronização agenda o envio). */
export const afterWrite = { fn: () => {} };
const SIG = { transactions, accounts, categories, invoices, budgets, plans } as const;
type Loaded = keyof typeof SIG;

/** Grava (validação + retentativa) e só então atualiza a tela. */
export async function save<S extends Loaded>(store: S, recs: Stores[S][]): Promise<boolean> {
  if (!recs.length) return true;
  try {
    await repo.put(store, recs);
  } catch (e) { toastError(e); return false; }
  const sig = SIG[store] as unknown as { value: Stores[S][] };
  const byId = new Map(recs.map(r => [r.id, r]));
  const kept = sig.value.map(r => byId.get(r.id) ?? r);
  const seen = new Set(sig.value.map(r => r.id));
  sig.value = [...kept, ...recs.filter(r => !seen.has(r.id))];
  afterWrite.fn();
  return true;
}

export async function saveCalendar(cal: Calendar) {
  try {
    await repo.setMeta('calendar', cal);
    await repo.setMeta('calendarStamp', nowIso());
  } catch (e) { toastError(e); return false; }
  calendar.value = cal;
  afterWrite.fn();
  return true;
}
export async function saveHousehold(h: Household) {
  try { await repo.setMeta('household', h); } catch (e) { toastError(e); return false; }
  household.value = h;
  if (profile.value.household_id !== h.id) await saveProfile({ ...profile.value, household_id: h.id });
  afterWrite.fn();
  return true;
}
export async function saveOthers(list: OtherData[]) {
  try { await repo.setMeta('others', list); } catch (e) { toastError(e); return false; }
  others.value = list;
  return true;
}
export async function saveProfile(p: Profile) {
  try { await repo.setMeta('profile', p); } catch (e) { toastError(e); return false; }
  profile.value = p;
  return true;
}

/** Recarrega tudo do aparelho (depois de restaurar backup ou limpar dados). */
export async function reload() {
  const [txs, accs, cats, invs, buds, pls, hh, oth, cal, prof, set] = await Promise.all([
    repo.all('transactions'), repo.all('accounts'), repo.all('categories'), repo.all('invoices'), repo.all('budgets'), repo.all('plans'),
    repo.getMeta('household'), repo.getMeta('others'),
    repo.getMeta('calendar'), repo.getMeta('profile'), repo.getMeta('settings'),
  ]);
  batch(() => {
    transactions.value = txs; accounts.value = accs; categories.value = cats; invoices.value = invs; budgets.value = buds; plans.value = pls; household.value = hh; others.value = oth ?? [];
    calendar.value = cal ?? DEFAULT_CALENDAR;
    if (prof) profile.value = prof;
    settings.value = set ?? {};
  });
}

/** Primeira execução: categorias padrão, regra do dia 27 e um perfil local (funciona 100% sem login). */
export async function seedIfEmpty(r: Repository) {
  if (!(await r.getMeta('profile'))) await r.setMeta('profile', { user_id: newId('usr'), display_name: '' });
  if (!(await r.getMeta('calendar'))) await r.setMeta('calendar', DEFAULT_CALENDAR);
  const cats = await r.all('categories');
  if (!cats.length) await r.put('categories', DEFAULT_CATEGORIES);
  else { const add = missingDefaults(cats, nowIso()); if (add.length) await r.put('categories', add); }
}

export async function init(r: Repository = new IdbRepository()) {
  repo = r;
  try {
    await seedIfEmpty(r);
    await reload();
    period.value = currentPeriod(calendar.value);
    ready.value = true;
    await cleanupPlanned();
  } catch (e) {
    console.error(e);
    loadError.value = t.err.load;
  }
}

/** Apaga tudo e volta ao estado de primeira execução. */
export async function wipeAll() {
  await repo.clearAll();
  await seedIfEmpty(repo);
  await reload();
  period.value = currentPeriod(calendar.value);
}

export const countBy = (field: 'account_id' | 'category_id' | 'subcategory_id', id: Id) =>
  transactions.value.reduce((n, x) => n + (alive(x) && x[field] === id ? 1 : 0), 0);

export type { StoreName };

export async function saveSettings(s: Settings) {
  try { await repo.setMeta('settings', s); } catch (e) { toastError(e); return false; }
  settings.value = s;
  return true;
}

/** 6.3.5: ao abrir, previstos de período encerrado ou já realizados saem (exclusão lógica), com Desfazer. */
export async function cleanupPlanned(day = today()) {
  const stale = stalePlanned(transactions.value, calendar.value, day);
  if (!stale.length) return 0;
  const at = nowIso();
  if (!(await save('transactions', stale.map(x => ({ ...x, deleted_at: at, updated_at: at }))))) return 0;
  await saveSettings({ ...settings.value, lastCleanup: { at, count: stale.length } });
  toast(t.imp.cleanup(stale.length), { undo: () => { const u = nowIso(); save('transactions', stale.map(x => ({ ...x, deleted_at: null, updated_at: u }))); } });
  return stale.length;
}
