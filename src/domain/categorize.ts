// Categorização no modo manual: 1) histórico (a mesma descrição já categorizada antes), 2) palavras-chave padrão,
// 3) aliases das categorias, 4) Outros. Sempre com o motivo, para a revisão mostrar de onde veio a sugestão.
import type { Category, Id, Transaction } from './types';
import { alive } from './types';
import { FALLBACK_CATEGORY } from './categories';
import { fmtDayMonth } from './dates';
import { normDesc } from './text';

export interface Suggestion { category_id: Id; subcategory_id: Id | null; reason: string; source: 'history' | 'keyword' | 'issuer' | 'alias' | 'fallback' }
export interface History { byDesc: Map<string, { category_id: Id; subcategory_id: Id | null; description: string; date: string }> }

/** Índice descrição normalizada → última categoria usada (ignora "Outros" e excluídos). */
export function buildHistory(txs: Transaction[]): History {
  const byDesc: History['byDesc'] = new Map();
  const sorted = txs.filter(t => alive(t) && t.category_id !== FALLBACK_CATEGORY).sort((a, b) => (a.updated_at ?? '').localeCompare(b.updated_at ?? '') || a.posted_date.localeCompare(b.posted_date));
  for (const t of sorted) {
    const k = normDesc(t.description);
    if (k) byDesc.set(k, { category_id: t.category_id, subcategory_id: t.subcategory_id ?? null, description: t.description, date: t.posted_date });
  }
  return { byDesc };
}

type Rule = [RegExp, Id, Id | null];
const C = 'cat_sys_';
/** Palavras-chave padrão (pt-BR), sobre a descrição sem acento e em minúsculas. Só sugestão: o histórico vence. */
export const KEYWORDS: Rule[] = [
  // conta corrente (achados no extrato do Itaú)
  [/\bitau mc\b|\bpers black\b|\bpag(to)? fatura\b|\bfatura cart/, `${C}transf`, `${C}transf_cartao`],
  [/folha pagamento|adiantamento salari|\bsalario\b/, `${C}receita`, `${C}receita_salario`],
  [/remuner basica poup|juros poup|\bcor jscp\b|\bjscp\b|rendimento/, `${C}receita`, `${C}receita_rendimentos`],
  [/contrb pgbl|\bpgbl\b/, `${C}invest`, `${C}invest_pgbl`],
  [/cripto/, `${C}invest`, `${C}invest_cripto`],
  [/resgate cdb|\bdi resgate|aplicacao|compra td\b|tesouro|\bcdb\b|\blci\b|\blca\b/, `${C}invest`, `${C}invest_rf`],
  [/\bda pmsp\b|\biptu\b/, `${C}casa`, `${C}casa_iptu`],
  [/eletropaulo|\benel\b|\bcpfl\b|\blight\b|energia/, `${C}casa`, `${C}casa_energia`],
  [/sabesp|comgas|\bnaturgy\b/, `${C}casa`, `${C}casa_agua_gas`],
  [/\bvivo\b|\bclaro\b|\btim\b|\boi\b|\bnet servicos\b/, `${C}casa`, `${C}casa_internet`],
  [/e-?soci|esocial|\bdae\b/, `${C}casa`, `${C}casa_esocial`],
  [/financ(iamento)? imobiliario/, `${C}casa`, `${C}casa_financiamento`],
  [/condominio|aluguel/, `${C}casa`, `${C}casa_condominio`],
  [/\biof\b|seguro cartao|anuidade|tarifa|\bencargos?\b|juros (?!poup)/, `${C}impostos`, null],
  [/associacao brasileira de edu|escola|colegio/, `${C}educacao`, `${C}educacao_escola`],
  [/seven english|curso|udemy|alura|coursera|ingles/, `${C}educacao`, `${C}educacao_cursos`],
  [/fund saude|unimed|amil|bradesco saude|sulamerica|\bplano de saude/, `${C}saude`, `${C}saude_plano`],
  // cartão e uso geral
  [/ifood|rappi|\bdelivery\b|ze delivery/, `${C}aliment`, `${C}aliment_delivery`],
  [/uber|\b99\s?(app|pop|taxi)?\b|cabify|taxi/, `${C}transporte`, `${C}transporte_app`],
  [/posto|shell|ipiranga|petrobras|\bbr mania\b|combustiv/, `${C}transporte`, `${C}transporte_combustivel`],
  [/estacion|estapar|sem parar|conectcar|veloe|pedagio|zul\b/, `${C}transporte`, `${C}transporte_estac`],
  [/drogasil|droga ?raia|\braia\d*\b|pague menos|farmac|drogaria|drogal|\bpanvel\b|rd saude/, `${C}saude`, `${C}saude_farmacia`],
  [/laborat|fleury|delboni|clinica|consult|hospital|dr\.? /, `${C}saude`, `${C}saude_consultas`],
  [/mercado(?!\s*livre|livre|\*mercadol)|supermerc|carrefour|pao de acucar|\bextra\b|assai|atacad|hortifruti|oba\b|st marche|zaffari/, `${C}aliment`, `${C}aliment_mercado`],
  [/restaurante|lanchonete|padaria|pizzar|burger|mc ?donald|outback|cafe|cafeteria|bar\b|sushi|churrasc|parrilla|cookies|kopenhagen|kibon|sorvet/, `${C}aliment`, `${C}aliment_restaurante`],
  [/netflix|spotify|disney|hbo|\bmax\b|prime video|amazon prime|globoplay|youtube|apple\.com\/bill|icloud|deezer|paramount/, `${C}assinaturas`, null],
  [/cinema|kinoplex|cinemark|ingresso|teatro|show|parque/, `${C}lazer`, null],
  [/renner|riachuelo|c ?& ?a\b|\bcea\b|zara|hering|marisa|shein|centauro|netshoes|sephora|boticario|natura/, `${C}vestuario`, null],
];

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ');

/** Categoria impressa pelo emissor (fatura do Itaú) → categoria padrão. DIVERSOS não diz nada. */
export const ISSUER_MAP: Record<string, Id> = {
  'ALIMENTAÇÃO': `${C}aliment`, 'SUPERMERCADO': `${C}aliment`, 'VESTUÁRIO': `${C}vestuario`, 'SAÚDE': `${C}saude`, 'EDUCAÇÃO': `${C}educacao`,
  'VEÍCULOS': `${C}transporte`, 'POSTO': `${C}transporte`, 'TURISMO E ENTRETENIM': `${C}lazer`, 'HOBBY': `${C}lazer`, 'MORADIA': `${C}casa`,
};

export function suggestCategory(description: string, history: History, cats: Category[], issuerCategory?: string): Suggestion {
  const live = new Map(cats.filter(alive).map(c => [c.id, c]));
  const k = normDesc(description);
  const h = k ? history.byDesc.get(k) : undefined;
  if (h && live.has(h.category_id)) {
    return { category_id: h.category_id, subcategory_id: h.subcategory_id && live.has(h.subcategory_id) ? h.subcategory_id : null, reason: `como em ${h.description} ${fmtDayMonth(h.date)}`, source: 'history' };
  }
  const p = plain(description);
  for (const [re, cat, sub] of KEYWORDS) {
    if (!re.test(p) || !live.has(cat)) continue;
    const word = p.match(re)?.[0].trim() ?? '';
    return { category_id: cat, subcategory_id: sub && live.has(sub) ? sub : null, reason: `palavra-chave "${word}"`, source: 'keyword' };
  }
  const ic = issuerCategory ? ISSUER_MAP[issuerCategory] : undefined;
  if (ic && live.has(ic)) return { category_id: ic, subcategory_id: null, reason: `categoria do Itaú "${issuerCategory}"`, source: 'issuer' };
  for (const c of live.values()) for (const a of c.aliases ?? []) {
    const na = plain(a).trim();
    if (na && p.includes(na)) {
      const top = c.parent_id ? c.parent_id : c.id;
      return { category_id: top, subcategory_id: c.parent_id ? c.id : null, reason: `apelido "${a}" de ${c.name}`, source: 'alias' };
    }
  }
  return { category_id: FALLBACK_CATEGORY, subcategory_id: null, reason: '', source: 'fallback' };
}
