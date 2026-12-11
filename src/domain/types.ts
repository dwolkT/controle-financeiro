// Tipos do padrão de arquivos v1.1 (src/storage/schema.json). Validados pelo Ajv antes de toda gravação.

export type Id = string;
export type DateStr = string;      // AAAA-MM-DD
export type Timestamp = string;    // ISO 8601 UTC
export type PeriodKey = string;    // AAAA-MM
export type Visibility = 'private' | 'household';
export type AssetClass = 'pgbl' | 'vgbl' | 'renda_fixa' | 'renda_variavel' | 'fundo' | 'cripto' | 'tesouro' | 'outro';
export type PublicationLevel = 'none' | 'total' | 'by_class' | 'detailed';
export type Kind = 'transactions' | 'investments' | 'categories' | 'accounts' | 'invoices' | 'budgets' | 'plans' | 'periods' | 'household';

export interface Audit {
  created_at?: Timestamp;
  updated_at?: Timestamp;
  updated_by_user_id?: Id;
  deleted_at?: Timestamp | null;
}

export interface Owner { user_id: Id; display_name: string }

export interface Envelope {
  kind: Kind;
  schema_version: string;
  exported_at: Timestamp;
  owner: Owner;
  household_id?: Id;
  default_currency?: string;
  scope?: 'all' | 'household_only';
  mode?: 'snapshot' | 'delta';
  since?: Timestamp;
  range?: { from?: DateStr; to?: DateStr };
  generator?: { app?: string; version?: string };
}

export interface Transaction extends Audit {
  id: Id;
  owner_user_id?: Id;
  account_id: Id;
  posted_date: DateStr;
  purchase_date?: DateStr;
  period_override?: PeriodKey;
  description: string;
  description_raw?: string;
  amount_minor: number;
  currency?: string;
  status: 'planned' | 'posted';
  category_id: Id;
  subcategory_id?: Id | null;
  tags?: string[];
  shared?: { is_shared: boolean; source?: 'rule' | 'manual'; owner_share_pct?: number };
  installment?: { number: number; total: number };
  invoice_id?: Id;
  linked_transaction_id?: Id;
  linked_movement_id?: Id;
  excluded?: boolean;
  visibility?: Visibility;
  notes?: string;
  import?: { batch_id?: Id; source_file?: string; content_hash?: string };
}

export interface Position extends Audit {
  id: Id;
  account_id: Id;
  asset_class: AssetClass;
  name: string;
  ticker?: string;
  currency?: string;
  as_of_date: DateStr;
  quantity?: string;
  unit_price?: string;
  market_value_minor: number;
  cost_basis_minor?: number;
  maturity_date?: DateStr;
  rate?: string;
  active?: boolean;
  visibility?: Visibility;
}

export interface Movement extends Audit {
  id: Id;
  position_id: Id;
  type: 'aporte' | 'resgate' | 'rendimento' | 'dividendo' | 'taxa' | 'imposto' | 'transferencia_entre_ativos';
  date: DateStr;
  amount_minor: number;
  quantity?: string;
  unit_price?: string;
  linked_transaction_id?: Id;
  notes?: string;
}

export type ClassTotals = Partial<Record<AssetClass, number>>;
export interface InvestmentSnapshot { period: PeriodKey; total_minor: number; by_class?: ClassTotals }
export interface InvestmentSummary {
  level: Exclude<PublicationLevel, 'none'>;
  as_of_date: DateStr;
  total_minor: number;
  by_class?: ClassTotals;
  history?: InvestmentSnapshot[];
}

export interface Category extends Audit {
  id: Id;
  key: string;
  name: string;
  parent_id: Id | null;
  kind?: 'income' | 'expense' | 'investment' | 'transfer';
  scope?: 'system' | 'household' | 'user';
  sort_order?: number;
  active?: boolean;
  shared_by_default?: boolean;
  color?: string;
  aliases?: string[];
}

export interface Account extends Audit {
  id: Id;
  name: string;
  type: 'checking' | 'savings' | 'credit_card' | 'investment' | 'cash' | 'wallet';
  institution?: string;
  owner_user_id: Id;
  currency?: string;
  last4?: string;
  credit_card?: { closing_day?: number; due_day?: number; settlement_account_id?: Id; brand?: string };
  opening_balance_minor?: number;
  opening_balance_date?: DateStr;
  active?: boolean;
  visibility?: Visibility;
  co_owner_user_ids?: Id[];
}

export interface InvoicePart { batch_id?: Id; source_file?: string; amount_minor: number; imported_at?: Timestamp }
/** 6.4: fatura de cartão, uma por (cartão, vencimento). Estado, pago e diferença são derivados. */
export interface Invoice extends Audit {
  id: Id;
  account_id: Id;
  settlement_account_id?: Id;
  due_date: DateStr;
  closing_date?: DateStr;
  total_minor: number;
  total_manual?: boolean;
  parts?: InvoicePart[];
  payment?: { transaction_id: Id; linked_at?: Timestamp };
  notes?: string;
  visibility?: Visibility;
}

export interface Share { user_id: Id; share_pct: number }
export interface PlanItem {
  id: Id; label: string; origin?: 'history' | 'manual'; category_id?: Id; subcategory_id?: Id | null;
  history_avg_minor?: number; monthly_minor: number; edited?: boolean; month_overrides?: Record<string, number>;
  payer_user_id?: Id | null; share_override?: Share[]; notes?: string;
}
export interface Plan extends Audit {
  id: Id; household_id: Id; name?: string; year: number; status: 'draft' | 'active' | 'archived';
  basis?: { method?: 'history_average'; months?: number; from?: PeriodKey; to?: PeriodKey; adjustment_pct?: number }; participants: Share[]; items: PlanItem[];
}

export interface Calendar {
  rule: { start_day: number; start_in: 'previous_month' | 'same_month' };
  overrides?: { key: PeriodKey; label?: string; start: DateStr; end: DateStr }[];
}

export interface Member { user_id: Id; display_name: string; color?: string; default_share_pct?: number; joined_at?: Timestamp }
export interface Household extends Audit { id: Id; name: string; default_currency?: string; members: Member[] }

export interface TransactionsFile extends Envelope { kind: 'transactions'; transactions: Transaction[] }
export interface InvestmentsFile extends Envelope {
  kind: 'investments';
  positions: Position[];
  movements: Movement[];
  publication?: { level: PublicationLevel; include_history?: boolean };
  history?: InvestmentSnapshot[];
  summary?: InvestmentSummary;
}
export interface CategoriesFile extends Envelope { kind: 'categories'; categories: Category[] }
export interface AccountsFile extends Envelope { kind: 'accounts'; accounts: Account[] }
export interface PlansFile extends Envelope { kind: 'plans'; plans: Plan[] }
export interface PeriodsFile extends Envelope { kind: 'periods'; calendar: Calendar }
export interface HouseholdFile extends Envelope { kind: 'household'; household: Household }
export interface InvoicesFile extends Envelope { kind: 'invoices'; invoices: Invoice[] }
/** 6.6: valor mensal sem sinal; o sentido vem do kind da categoria. Exceções por mês-base ("01".."12"). */
export interface BudgetLine { category_id: Id; subcategory_id?: Id | null; monthly_minor: number; month_overrides?: Record<string, number>; notes?: string }
export interface Budget extends Audit {
  id: Id; name?: string; year: number; status: 'draft' | 'active' | 'archived';
  derived_from?: { budget_id?: Id; year?: number; adjustment_pct?: number };
  lines: BudgetLine[]; visibility?: Visibility;
}
export interface BudgetsFile extends Envelope { kind: 'budgets'; budgets: Budget[] }

export type DataFile = TransactionsFile | InvestmentsFile | CategoriesFile | AccountsFile | PlansFile | PeriodsFile
  | HouseholdFile | InvoicesFile | BudgetsFile;

export const SCHEMA_VERSION = '1.1.0';
export const vis = (r: { visibility?: Visibility }): Visibility => r.visibility ?? 'private';
export const alive = (r: Audit) => !r.deleted_at;
