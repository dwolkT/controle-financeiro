import { useMemo, useState } from 'preact/hooks';
import type { Invoice, Transaction } from '../../../domain/types';
import { subcategoriesOf, topCategories } from '../../../domain/categories';
import { fmtDateBr } from '../../../domain/dates';
import { fmtMoney, toInput } from '../../../domain/money';
import { newId, nowIso } from '../../../domain/ids';
import { addPart, findInvoice } from '../../../domain/invoices';
import { parseAmount } from '../../../import/table';
import { commit, type Prepared, type ReviewRow } from '../../../import';
import { calendar, invoices, liveCategories, period, profile, save, toast } from '../../state';
import { periodOf } from '../../../domain/periods';
import { t } from '../../../i18n/pt-BR';

const PAGE = 200;

/** Revisão: marcado = importa. Igual/parecido vêm desmarcados; previsto correspondente promove o previsto. */
export function Review(props: { prepared: Prepared; accountId: string; accountName: string; isCard: boolean; dueDate: string | null; onBack: () => void; onDone: () => void }) {
  const { prepared } = props;
  const cats = liveCategories.value;
  const tops = useMemo(() => topCategories(cats), [cats]);
  const [rows, setRows] = useState<ReviewRow[]>(prepared.rows);
  const [limit, setLimit] = useState(PAGE);
  const [saving, setSaving] = useState(false);
  const [bad, setBad] = useState<Set<number>>(new Set());

  const inc = rows.filter(r => r.include).length;
  const all = rows.length > 0 && inc === rows.length;
  const upd = (key: number, p: Partial<ReviewRow>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...p } : r)));
  const totalOk = prepared.printedTotal_minor != null && prepared.total_minor === prepared.printedTotal_minor;

  async function doSave() {
    if (bad.size) return;
    setSaving(true);
    try {
      const now = nowIso();
      const due = props.isCard ? props.dueDate : null;
      const prevInv = due ? findInvoice(invoices.value, props.accountId, due) : undefined;
      const res = commit(rows, { accountId: props.accountId, ownerId: profile.value.user_id, now, ...(due ? { invoiceId: prevInv?.id ?? newId('ivc') } : {}) });
      const before = res.promotes.map(p => rows.find(r => r.match?.tx.id === p.id)!.match!.tx);
      const linkedBefore = res.links.map(l => rows.find(r => r.match?.tx.id === l.id)!.match!.tx);
      const touched = [...res.creates, ...res.promotes, ...res.links].some(x => x.invoice_id);
      // 6.4.1: cria a fatura (cartão, vencimento) ou soma esta importação como mais uma parte
      const inv: Invoice | null = due && touched ? addPart(prevInv, {
        accountId: props.accountId, due, now, id: [...res.creates, ...res.promotes, ...res.links].find(x => x.invoice_id)!.invoice_id,
        part: { batch_id: res.batchId, source_file: [...new Set(rows.map(r => r.source))].join(', ').slice(0, 200), amount_minor: Math.max(0, res.invoice_minor), imported_at: now },
      }) : null;
      if (!(await save('transactions', [...res.creates, ...res.promotes, ...res.links]))) return;
      if (inv && !(await save('invoices', [inv]))) return;
      const dates = [...res.creates, ...res.promotes].filter(x => x.status === 'posted').map(x => x.posted_date).sort();
      if (dates.length) period.value = periodOf(dates[dates.length - 1], calendar.value);
      toast(t.imp.done(res.created, res.promoted, res.ignoredDup) + (inv ? ` ${t.imp.invoiceSaved(fmtDateBr(inv.due_date), fmtMoney(inv.total_minor))}` : ''), {
        undo: async () => {
          const at = nowIso();
          const undone: Transaction[] = [...res.creates.map(c => ({ ...c, deleted_at: at, updated_at: at })), ...[...before, ...linkedBefore].map(b => ({ ...b, updated_at: at }))];
          if (!(await save('transactions', undone))) return;
          if (inv) await save('invoices', [prevInv ? { ...prevInv, updated_at: at } : { ...inv, deleted_at: at, updated_at: at }]);
          toast(t.imp.undoImport(res.created + res.promoted));
        },
      });
      props.onDone();
    } finally { setSaving(false); }
  }

  return (
    <div class="stack">
      <section class="card">
        <div class="row" style={{ justifyContent: 'space-between' }}>
          <p style={{ margin: 0 }} data-testid="review-summary"><strong>{props.accountName}</strong> · {t.imp.summary(rows.length, inc)}</p>
          {prepared.total_minor != null && (
            <p style={{ margin: 0 }} data-testid="invoice-total">{t.imp.invoiceTotal}: <strong class="num">{fmtMoney(prepared.total_minor)}</strong>
              {prepared.printedTotal_minor != null && <span class={totalOk ? 'muted' : 'err'}> · {t.imp.printedTotal} {fmtMoney(prepared.printedTotal_minor)} ({totalOk ? t.imp.totalOk : t.imp.totalDiff})</span>}
            </p>
          )}
        </div>
        {(prepared.ignored.length > 0 || prepared.skipped.length > 0) && (
          <details style={{ marginTop: '8px' }}>
            <summary class="hint" style={{ cursor: 'pointer' }}>{[prepared.ignored.length ? t.imp.ignored(prepared.ignored.length) : '', prepared.skipped.length ? t.imp.skipped(prepared.skipped.length) : ''].filter(Boolean).join(' · ')}</summary>
            <ul class="hint">
              {prepared.ignored.map(l => <li>{fmtDateBr(l.date)} {l.description} {fmtMoney(l.amount_minor)} — {l.reason}</li>)}
              {prepared.skipped.slice(0, 50).map(s => <li>{s.raw.slice(0, 120)} — {s.reason}</li>)}
            </ul>
          </details>
        )}
      </section>

      <section class="card">
        <div class="tx-wrap">
          <table class="tx review" data-testid="review-table">
            <thead><tr>
              <th class="sel"><input type="checkbox" aria-label={t.imp.includeAll} checked={all} onChange={() => setRows(rs => rs.map(r => ({ ...r, include: !all })))} /></th>
              <th>{t.imp.date}</th><th>{t.imp.description}</th><th>{t.tx.category}</th><th class="amt">{t.imp.amount}</th>
            </tr></thead>
            <tbody>
              {rows.slice(0, limit).map(r => {
                const subs = subcategoriesOf(cats, r.category_id);
                const badges: [string, string][] = [];
                if (r.match?.kind === 'equal') badges.push(['dup', t.imp.exists]);
                if (r.match?.kind === 'similar') badges.push(['dup', `${t.imp.similar}: ${r.match.tx.description} ${fmtDateBr(r.match.tx.posted_date)}`]);
                if (r.match?.kind === 'planned') badges.push(['promo', t.imp.promotes]);
                if (r.dupOfRow != null) badges.push(['dup', t.imp.repeated]);
                if (r.status === 'planned') badges.push(['planned', r.future ? `${t.imp.planned} · ${t.imp.nextInvoice}` : t.imp.planned]);
                if (r.purchase_date) badges.push(['', `${t.imp.orig} ${fmtDateBr(r.purchase_date)}`]);
                if (r.refund) badges.push(['', t.imp.refund]);
                else if (r.excluded) badges.push(['', t.imp.excluded]);
                return (
                  <tr key={r.key} aria-selected={r.include} class={r.include ? '' : 'off'}>
                    <td class="sel"><input type="checkbox" aria-label={t.imp.includeRow(r.description)} checked={r.include} onChange={e => upd(r.key, { include: e.currentTarget.checked })} /></td>
                    <td class="c-date"><input class="input" type="date" aria-label={`${t.imp.date}: ${r.description}`} value={r.date} onInput={e => e.currentTarget.value && upd(r.key, { date: e.currentTarget.value })} /></td>
                    <td class="c-desc">
                      <input class="input" aria-label={`${t.imp.description}: ${r.description}`} value={r.description} maxLength={200} onChange={e => upd(r.key, { description: e.currentTarget.value })} />
                      <div class="tags">
                        {badges.map(([cls, label]) => <span class={`tag ${cls}`}>{label}</span>)}
                        {r.reason && <span class="reason">{t.imp.reason}: {r.reason}</span>}
                      </div>
                    </td>
                    <td class="c-cat"><div class="cat-cells">
                      <select class="input" aria-label={`${t.tx.category}: ${r.description}`} value={r.category_id} onChange={e => upd(r.key, { category_id: e.currentTarget.value, subcategory_id: null, reason: 'escolhida à mão' })}>
                        {tops.map(c => <option value={c.id}>{c.name}</option>)}
                      </select>
                      <select class="input" aria-label={`${t.tx.subcategory}: ${r.description}`} value={r.subcategory_id ?? ''} disabled={!subs.length} onChange={e => upd(r.key, { subcategory_id: e.currentTarget.value || null, reason: 'escolhida à mão' })}>
                        <option value="">{t.tx.none}</option>
                        {subs.map(s => <option value={s.id}>{s.name}</option>)}
                      </select>
                    </div></td>
                    <td class="amt">
                      <input class={`input num amt-in ${r.amount_minor < 0 ? 'exp' : 'inc'}`} inputMode="decimal" aria-label={`${t.imp.amount}: ${r.description}`}
                        aria-invalid={bad.has(r.key)} defaultValue={`${r.amount_minor < 0 ? '-' : ''}${toInput(r.amount_minor)}`}
                        onChange={e => {
                          const v = parseAmount(e.currentTarget.value);
                          setBad(b => { const n = new Set(b); if (v == null || v === 0) n.add(r.key); else n.delete(r.key); return n; });
                          if (v != null && v !== 0) upd(r.key, { amount_minor: v });
                        }} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length > limit && <div class="list-foot"><button type="button" class="btn" onClick={() => setLimit(l => l + PAGE)}>{t.tx.showMore(Math.min(PAGE, rows.length - limit))}</button></div>}
      </section>

      {bad.size > 0 && <p class="err" role="alert">{t.imp.badAmount}</p>}
      <div class="row end review-actions">
        <button type="button" class="btn" onClick={props.onBack}>{t.imp.back}</button>
        <button type="button" class="btn primary" disabled={saving || bad.size > 0} onClick={doSave}>{saving ? t.imp.saving : t.imp.save(inc)}</button>
      </div>
    </div>
  );
}
