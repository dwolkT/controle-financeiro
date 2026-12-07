// Categorias: dois níveis, tipo (`kind`) declarado na categoria e herdado pela subcategoria.
import type { Category, Id, Transaction } from './types';
import { alive } from './types';

export type CategoryKind = NonNullable<Category['kind']>;

const top = (id: string, key: string, name: string, kind: CategoryKind, color: string, extra: Partial<Category> = {}): Category =>
  ({ id, key, name, parent_id: null, kind, scope: 'system', color, ...extra });
const sub = (parent: string, id: string, key: string, name: string, extra: Partial<Category> = {}): Category =>
  ({ id, key, name, parent_id: parent, ...extra });

/**
 * Taxonomia padrão da primeira execução. Decisões tomadas:
 *  - 15.1: resgate só em Investimentos (não há "Resgate" em Receita);
 *  - 15.2: mesada e ajuda a familiar em "Família" (despesa); Transferências só entre contas próprias e cartão;
 *  - 15.5: só Casa e Educação são despesa comum por padrão;
 *  - 6.8.3: Investimentos com PGBL, Renda Fixa, Renda Variável e Cripto.
 */
export const DEFAULT_CATEGORIES: Category[] = [
  top('cat_sys_receita', 'receita', 'Receita', 'income', '#237A55'),
  sub('cat_sys_receita', 'cat_sys_receita_salario', 'salario', 'Salário'),
  sub('cat_sys_receita', 'cat_sys_receita_rendimentos', 'rendimentos', 'Rendimentos'),
  sub('cat_sys_receita', 'cat_sys_receita_outras', 'outras_receitas', 'Outras receitas'),
  top('cat_sys_casa', 'casa', 'Casa', 'expense', '#2455C3', { shared_by_default: true }),
  sub('cat_sys_casa', 'cat_sys_casa_condominio', 'condominio', 'Aluguel e condomínio'),
  sub('cat_sys_casa', 'cat_sys_casa_iptu', 'iptu', 'IPTU'),
  sub('cat_sys_casa', 'cat_sys_casa_energia', 'energia', 'Luz'),
  sub('cat_sys_casa', 'cat_sys_casa_agua_gas', 'agua_gas', 'Água e gás'),
  sub('cat_sys_casa', 'cat_sys_casa_internet', 'internet', 'Internet e telefone'),
  sub('cat_sys_casa', 'cat_sys_casa_diarista', 'diarista', 'Diarista'),
  sub('cat_sys_casa', 'cat_sys_casa_esocial', 'esocial', 'eSocial'),
  sub('cat_sys_casa', 'cat_sys_casa_manutencao', 'manutencao', 'Manutenção'),
  sub('cat_sys_casa', 'cat_sys_casa_financiamento', 'financiamento_imobiliario', 'Financiamento imobiliário'),
  top('cat_sys_aliment', 'alimentacao', 'Alimentação', 'expense', '#C2410C'),
  sub('cat_sys_aliment', 'cat_sys_aliment_mercado', 'mercado', 'Mercado'),
  sub('cat_sys_aliment', 'cat_sys_aliment_restaurante', 'restaurante', 'Restaurante'),
  sub('cat_sys_aliment', 'cat_sys_aliment_delivery', 'delivery', 'Delivery'),
  top('cat_sys_transporte', 'transporte', 'Transporte', 'expense', '#0E7490'),
  sub('cat_sys_transporte', 'cat_sys_transporte_combustivel', 'combustivel', 'Combustível'),
  sub('cat_sys_transporte', 'cat_sys_transporte_app', 'app_taxi', 'App e táxi'),
  sub('cat_sys_transporte', 'cat_sys_transporte_estac', 'estacionamento', 'Estacionamento e pedágio'),
  top('cat_sys_saude', 'saude', 'Saúde', 'expense', '#BE185D'),
  sub('cat_sys_saude', 'cat_sys_saude_plano', 'plano_saude', 'Plano de saúde'),
  sub('cat_sys_saude', 'cat_sys_saude_farmacia', 'farmacia', 'Farmácia'),
  sub('cat_sys_saude', 'cat_sys_saude_consultas', 'consultas', 'Consultas e exames'),
  top('cat_sys_educacao', 'educacao', 'Educação', 'expense', '#6D28D9', { shared_by_default: true }),
  sub('cat_sys_educacao', 'cat_sys_educacao_escola', 'escola', 'Escola'),
  sub('cat_sys_educacao', 'cat_sys_educacao_cursos', 'cursos', 'Cursos'),
  top('cat_sys_familia', 'familia', 'Família', 'expense', '#9333EA'),
  sub('cat_sys_familia', 'cat_sys_familia_mesada', 'mesada', 'Mesada'),
  sub('cat_sys_familia', 'cat_sys_familia_ajuda', 'ajuda_familiar', 'Ajuda a familiar'),
  top('cat_sys_lazer', 'lazer', 'Lazer', 'expense', '#DB2777'),
  top('cat_sys_vestuario', 'vestuario', 'Vestuário', 'expense', '#475569'),
  top('cat_sys_assinaturas', 'assinaturas', 'Assinaturas', 'expense', '#4F46E5'),
  top('cat_sys_impostos', 'impostos_taxas', 'Impostos e taxas', 'expense', '#64748B'),
  top('cat_sys_outros', 'outros', 'Outros', 'expense', '#6B7280'),
  top('cat_sys_invest', 'investimentos', 'Investimentos', 'investment', '#9A6A12'),
  sub('cat_sys_invest', 'cat_sys_invest_pgbl', 'pgbl', 'PGBL'),
  sub('cat_sys_invest', 'cat_sys_invest_rf', 'renda_fixa', 'Renda Fixa'),
  sub('cat_sys_invest', 'cat_sys_invest_rv', 'renda_variavel', 'Renda Variável'),
  sub('cat_sys_invest', 'cat_sys_invest_cripto', 'cripto', 'Cripto'),
  top('cat_sys_transf', 'transferencias', 'Transferências', 'transfer', '#687083'),
  sub('cat_sys_transf', 'cat_sys_transf_contas', 'entre_contas', 'Entre contas próprias'),
  sub('cat_sys_transf', 'cat_sys_transf_cartao', 'pagto_cartao_credito', 'Pagto Cartão de Crédito',
    { aliases: ['Pagamento Efetuado', 'Pagamento Débito Automático'] }),
];
export const FALLBACK_CATEGORY = 'cat_sys_outros';

/** Categorias padrão que surgiram em versões novas e ainda não existem neste aparelho (as excluídas continuam excluídas). */
export const missingDefaults = (cats: Category[], now: string) => {
  const have = new Set(cats.map(c => c.id));
  return DEFAULT_CATEGORIES.filter(c => !have.has(c.id) && (!c.parent_id || have.has(c.parent_id))).map(c => ({ ...c, created_at: now, updated_at: now }));
};

export type CatIndex = Map<Id, Category>;
export const indexCategories = (cats: Category[]): CatIndex => new Map(cats.map(c => [c.id, c]));

/** Tipo da categoria: declarado na principal, herdado pela subcategoria (princípio 4). Nunca pelo sinal. */
export function kindOf(id: Id | null | undefined, idx: CatIndex): CategoryKind {
  const c = id ? idx.get(id) : undefined;
  if (!c) return 'expense';
  if (c.kind) return c.kind;
  const p = c.parent_id ? idx.get(c.parent_id) : undefined;
  return p?.kind ?? 'expense';
}

export const topCategories = (cats: Category[]) =>
  cats.filter(c => !c.parent_id && alive(c)).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, 'pt-BR'));
export const subcategoriesOf = (cats: Category[], parent: Id) =>
  cats.filter(c => c.parent_id === parent && alive(c)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

/**
 * 6.7.1: é despesa comum se a marcação manual disser que sim; sem marcação manual, vale a regra
 * da subcategoria (se ela declarar) ou, senão, a da categoria.
 */
export function isShared(t: Pick<Transaction, 'shared' | 'category_id' | 'subcategory_id'>, idx: CatIndex): boolean {
  if (t.shared?.source === 'manual') return t.shared.is_shared;
  const sub = t.subcategory_id ? idx.get(t.subcategory_id) : undefined;
  if (sub && sub.shared_by_default !== undefined) return sub.shared_by_default;
  return idx.get(t.category_id)?.shared_by_default ?? false;
}

/** Slug estável e sem acento para `key` (casar categorias entre pessoas). */
export const slugKey = (name: string) =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'categoria';
