import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Account, Budget, Calendar, Category, Household, Invoice, Movement, Owner, Plan, Position, Transaction } from '../domain/types';
import { assertRecord, type Def } from './validate';

// Repositório local (IndexedDB): um store por tipo do schema, mais `meta` (calendário, perfil e configurações).

export type { Invoice };
export interface Stores {
  transactions: Transaction; accounts: Account; categories: Category; invoices: Invoice; budgets: Budget;
  plans: Plan; positions: Position; movements: Movement;
}
export type StoreName = keyof Stores;
export const STORES: StoreName[] = ['transactions', 'accounts', 'categories', 'invoices', 'budgets', 'plans', 'positions', 'movements'];
const DEF: Record<StoreName, Def> = {
  transactions: 'Transaction', accounts: 'Account', categories: 'Category', invoices: 'Invoice', budgets: 'Budget',
  plans: 'Plan', positions: 'Position', movements: 'Movement',
};

/** linked_user_id / linked_name: a conta Microsoft a que este aparelho está vinculado (trava de conta). */
export interface Profile { user_id: string; display_name: string; household_id?: string; linked_user_id?: string; linked_name?: string }
export interface Settings { onboarded?: boolean; theme?: 'light' | 'dark'; lastImportAccount?: string; lastCleanup?: { at: string; count: number }; lockHintDismissed?: boolean }
/** Estado da sincronização: eTag de cada arquivo do OneDrive, arquivo (mês) de cada lançamento e a hora da última vez. */
export interface SyncMeta { etags: Record<string, string>; fileOf: Record<string, string>; lastSyncAt?: string }
/** calendarStamp: quando o calendário foi alterado por último (vale a versão mais nova entre aparelhos). */
/** Dados importados de outra pessoa da casa (arquivo da casa). Snapshot: cada importação substitui a anterior da mesma pessoa. */
export interface OtherData { owner: Owner; exported_at: string; imported_at: string; source_file: string; transactions: Transaction[]; categories: Category[] }
export interface Meta { calendar: Calendar; profile: Profile; settings: Settings; sync: SyncMeta; calendarStamp: string; household: Household; others: OtherData[] }

export interface Repository {
  /** Todos os registros, inclusive os com exclusão lógica (deleted_at). */
  all<S extends StoreName>(store: S): Promise<Stores[S][]>;
  /** Grava (insere ou substitui pelo id). Valida cada registro antes; com retentativas. */
  put<S extends StoreName>(store: S, recs: Stores[S][]): Promise<void>;
  getMeta<K extends keyof Meta>(key: K): Promise<Meta[K] | undefined>;
  setMeta<K extends keyof Meta>(key: K, value: Meta[K]): Promise<void>;
  /** Apaga tudo (inclusive meta). */
  clearAll(): Promise<void>;
}

export class StorageError extends Error {}

/** Tenta de novo até 3 vezes com espera crescente (seção 13): erro transitório não pode perder dado. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseMs = 150, sleep = (ms: number) => new Promise(r => setTimeout(r, ms))): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (e) {
      last = e;
      if (i < attempts - 1) await sleep(baseMs * 3 ** i);
    }
  }
  throw new StorageError(`Não foi possível gravar no aparelho depois de ${attempts} tentativas (${(last as Error)?.message ?? last}). Seus dados anteriores continuam salvos; tente de novo.`);
}

interface DB extends DBSchema {
  transactions: { key: string; value: Transaction };
  accounts: { key: string; value: Account };
  categories: { key: string; value: Category };
  invoices: { key: string; value: Invoice };
  budgets: { key: string; value: Budget };
  plans: { key: string; value: Plan };
  positions: { key: string; value: Position };
  movements: { key: string; value: Movement };
  meta: { key: string; value: { key: string; value: unknown } };
}

export class IdbRepository implements Repository {
  private db: Promise<IDBPDatabase<DB>>;
  constructor(name = 'controle-financeiro') {
    this.db = openDB<DB>(name, 1, {
      upgrade(db) {
        for (const s of STORES) db.createObjectStore(s, { keyPath: 'id' });
        db.createObjectStore('meta', { keyPath: 'key' });
      },
    });
  }
  async all<S extends StoreName>(store: S) {
    return (await (await this.db).getAll(store)) as Stores[S][];
  }
  async put<S extends StoreName>(store: S, recs: Stores[S][]) {
    recs.forEach((r, i) => assertRecord(DEF[store], r, `${DEF[store]} ${i + 1}`));   // inválido não grava (e não adianta repetir)
    if (!recs.length) return;
    await withRetry(async () => {
      const tx = (await this.db).transaction(store, 'readwrite');
      // gravação de um lote é atômica: ou entram todos, ou nenhum
      await Promise.all([...recs.map(r => tx.store.put(r as never)), tx.done]);
    });
  }
  async getMeta<K extends keyof Meta>(key: K) {
    return (await (await this.db).get('meta', key))?.value as Meta[K] | undefined;
  }
  async setMeta<K extends keyof Meta>(key: K, value: Meta[K]) {
    if (key === 'calendar') assertRecord('Calendar', value, 'Calendário');
    if (key === 'household') assertRecord('Household', value, 'Casa');
    await withRetry(async () => { await (await this.db).put('meta', { key, value }); });
  }
  async clearAll() {
    const db = await this.db;
    const tx = db.transaction([...STORES, 'meta'], 'readwrite');
    await Promise.all([...STORES.map(s => tx.objectStore(s).clear()), tx.objectStore('meta').clear(), tx.done]);
  }
}
