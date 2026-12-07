// Pipeline da importação: ler (readers) → normalizar (normalize) → regras (domain/import) → duplicidade e previsto
// (domain/dedup) → categoria sugerida (domain/categorize) → revisão → gravar. Sem IA no modo manual.
import type { Category, DateStr, Id, Transaction } from '../domain/types';
import { applyCardRules, exportDateFromName, pairRefunds, withInstallment, type Line } from '../domain/import';
import { matchLines, promote, type Match } from '../domain/dedup';
import { buildHistory, suggestCategory } from '../domain/categorize';
import { contentHash, normDesc } from '../domain/text';
import { newId } from '../domain/ids';
import type { Source } from './readers';
import { normalize, type Parsed, type Skipped } from './normalize';
import { detectDueDate, detectPrintedTotal } from './table';
import { addDays } from '../domain/dates';

export interface Hints { cardHint: boolean; dueDate?: DateStr; printedTotal_minor?: number; last4?: string; formats: string[]; lines: number }

/** Leitura prévia para preencher a tela: parece fatura? qual vencimento? */
export function hintsFor(sources: Source[], today: DateStr): Hints {
  const h: Hints = { cardHint: false, formats: [], lines: 0 };
  for (const s of sources) {
    const p = normalize(s, { ref: today });
    h.formats.push(p.format); h.lines += p.lines.length;
    h.cardHint ||= !!p.cardHint || /fatura/i.test(s.text.slice(0, 2000));
    h.dueDate ??= p.dueDate ?? detectDueDate(s.text) ?? undefined;
    h.printedTotal_minor ??= p.printedTotal_minor ?? (h.cardHint ? detectPrintedTotal(s.text) ?? undefined : undefined);
    h.last4 ??= p.last4;
  }
  return h;
}

export interface ReviewRow {
  key: number;
  include: boolean;
  date: DateStr;
  purchase_date?: DateStr;
  description: string;
  description_raw: string;
  amount_minor: number;
  installment?: { number: number; total: number };
  status: 'planned' | 'posted';
  excluded: boolean;
  refund?: boolean;
  /** Parcela de próxima fatura (previsto). */
  future?: boolean;
  category_id: Id;
  subcategory_id: Id | null;
  reason: string;
  match: Match | null;
  /** Repetida de uma linha de outro arquivo desta mesma importação. */
  dupOfRow?: number;
  source: string;
}
export interface Prepared {
  rows: ReviewRow[];
  ignored: (Line & { reason: string })[];
  skipped: (Skipped & { source: string })[];
  total_minor: number | null;
  printedTotal_minor?: number;
  formats: string[];
}
export interface PrepareInput {
  sources: Source[];
  accountId: Id;
  isCard: boolean;
  dueDate: DateStr | null;
  existing: Transaction[];
  categories: Category[];
  today: DateStr;
}

export function prepare(inp: PrepareInput): Prepared {
  const cats = inp.categories;
  const payAliases = cats.find(c => c.id === 'cat_sys_transf_cartao')?.aliases ?? [];
  const history = buildHistory(inp.existing);
  const out: Prepared = { rows: [], ignored: [], skipped: [], total_minor: inp.isCard ? 0 : null, formats: [] };
  let key = 0;
  for (const src of inp.sources) {
    const ref = exportDateFromName(src.name) ?? inp.today;
    const parsed: Parsed = normalize(src, { ref: inp.dueDate ?? ref, ...(inp.isCard && inp.dueDate ? { notAfter: addDays(inp.dueDate, 5) } : {}) });
    out.formats.push(parsed.format);
    if (parsed.printedTotal_minor != null) out.printedTotal_minor = (out.printedTotal_minor ?? 0) + parsed.printedTotal_minor;
    out.skipped.push(...parsed.skipped.map(s => ({ ...s, source: src.name })));
    let lines: Line[] = parsed.lines.map(l => ({
      date: l.date, description: withInstallment(l.description, l.installment), description_raw: l.raw, amount_minor: l.amount_minor,
      ...(l.installment ? { installment: l.installment } : {}), ...(l.future ? { future: true } : {}),
      ...(l.issuerCategory ? { issuerCategory: l.issuerCategory } : {}), source: src.name,
    }));
    if (inp.isCard) {
      const r = applyCardRules(lines, inp.dueDate, payAliases);
      lines = r.lines;
      out.total_minor! += r.total_minor;
      out.ignored.push(...r.ignored.map(l => ({ ...l, reason: 'pagamento da fatura (já está na conta corrente)' })));
    } else lines = pairRefunds(lines);

    const isPlanned = (l: Line) => !!l.future || (inp.isCard ? (l.purchase_date ?? l.date) : l.date) > ref;
    const cands = lines.map(l => ({ ...l, planned: isPlanned(l) }));
    const matches = matchLines(cands, inp.existing, inp.accountId);
    // repetida de outro arquivo desta mesma importação (extratos que se sobrepõem)
    const prev = out.rows.filter(r => !r.match && r.dupOfRow == null).map(r => ({
      id: `row_${r.key}`, account_id: inp.accountId, posted_date: r.date, description: r.description, amount_minor: r.amount_minor,
      status: 'posted' as const, category_id: r.category_id, ...(r.installment ? { installment: r.installment } : {}),
    }));
    const inner = prev.length ? matchLines(cands, prev, inp.accountId) : [];
    lines.forEach((l, i) => {
      const m = matches[i];
      const dup = !m && inner[i] && inner[i]!.kind !== 'planned' ? Number(inner[i]!.tx.id.slice(4)) : undefined;
      const planned = m?.kind === 'planned' ? m.tx : null;
      const s = planned ? { category_id: planned.category_id, subcategory_id: planned.subcategory_id ?? null, reason: 'do previsto' }
        : suggestCategory(l.description, history, cats, l.issuerCategory);
      const status = cands[i].planned ? 'planned' : 'posted';
      out.rows.push({
        key: key++, include: !(m && m.kind !== 'planned') && dup == null,
        date: l.date, ...(l.purchase_date ? { purchase_date: l.purchase_date } : {}),
        description: l.description, description_raw: l.description_raw, amount_minor: l.amount_minor,
        ...(l.installment ? { installment: l.installment } : {}),
        status: planned ? 'posted' : status, excluded: !!l.excluded, ...(l.refund ? { refund: true } : {}), ...(l.future ? { future: true } : {}),
        category_id: s.category_id, subcategory_id: s.subcategory_id, reason: s.reason, match: m, ...(dup != null ? { dupOfRow: dup } : {}), source: l.source,
      });
    });
  }
  return out;
}

/** invoiceId: fatura de cartão (6.4) a que os lançamentos desta fatura (não os das próximas) ficam ligados. */
export interface CommitCtx { accountId: Id; ownerId: Id; now: string; batchId?: Id; invoiceId?: Id }
/**
 * links: lançamentos que já existiam (linha desmarcada por ser igual ou parecida) e ainda não tinham fatura: passam a ter.
 * invoice_minor: quanto esta importação soma na fatura (positivo = devido ao cartão): os lançamentos ligados agora.
 */
export interface CommitResult {
  creates: Transaction[]; promotes: Transaction[]; links: Transaction[]; invoice_minor: number;
  created: number; promoted: number; ignoredDup: number; unchecked: number; batchId: Id;
}

/** Monta o que será gravado. Linhas marcadas viram lançamentos novos; as que casam com previsto promovem o previsto. */
export function commit(rows: ReviewRow[], ctx: CommitCtx): CommitResult {
  const batchId = ctx.batchId ?? newId('bat');
  const creates: Transaction[] = [], promotes: Transaction[] = [], links: Transaction[] = [];
  let ignoredDup = 0, unchecked = 0, invoice_minor = 0;
  const inv = (r: ReviewRow) => (ctx.invoiceId && !r.future && r.status === 'posted' ? { invoice_id: ctx.invoiceId } : {});
  const counts = (r: ReviewRow) => { if (inv(r).invoice_id && !r.excluded) invoice_minor -= r.amount_minor; };
  for (const r of rows) {
    if (!r.include) {
      if (r.match || r.dupOfRow != null) ignoredDup++; else unchecked++;
      const old = r.match && r.match.kind !== 'planned' ? r.match.tx : null;
      if (old && inv(r).invoice_id && !old.invoice_id && !old.deleted_at) {
        links.push({ ...old, invoice_id: ctx.invoiceId, updated_at: ctx.now });
        if (!old.excluded) invoice_minor -= old.amount_minor;
      }
      continue;
    }
    const description = r.description.trim().slice(0, 200) || r.description_raw.slice(0, 200);
    counts(r);
    if (r.match?.kind === 'planned') {
      const p = promote(r.match.tx, { ...r, description }, ctx.now);
      promotes.push({ ...p, category_id: r.category_id, subcategory_id: r.subcategory_id, ...(r.excluded ? { excluded: true } : {}), ...inv(r) });
      continue;
    }
    creates.push({
      id: newId('tx'), owner_user_id: ctx.ownerId, account_id: ctx.accountId,
      posted_date: r.date, ...(r.purchase_date ? { purchase_date: r.purchase_date } : {}),
      description, description_raw: r.description_raw, amount_minor: r.amount_minor, currency: 'BRL', status: r.status,
      category_id: r.category_id, subcategory_id: r.subcategory_id,
      ...(r.installment ? { installment: r.installment } : {}), ...(r.excluded ? { excluded: true } : {}), ...inv(r),
      import: { batch_id: batchId, source_file: r.source.slice(0, 200), content_hash: contentHash(`${ctx.accountId}|${r.date}|${normDesc(r.description)}|${r.amount_minor}`) },
      created_at: ctx.now, updated_at: ctx.now,
    });
  }
  return { creates, promotes, links, invoice_minor, created: creates.length, promoted: promotes.length, ignoredDup, unchecked, batchId };
}
