import { useMemo, useState } from 'preact/hooks';
import type { Account, Invoice, Transaction } from '../../domain/types';
import { alive } from '../../domain/types';
import { fmtDateBr, lastDayOfMonth } from '../../domain/dates';
import { fmtMoney, parseMoney, toInput } from '../../domain/money';
import { newId, nowIso } from '../../domain/ids';
import { periodOf, periodRange } from '../../domain/periods';
import { findInvoice, invoiceView, linkPayment, paymentCandidates, setTotal, TOLERANCE_MINOR } from '../../domain/invoices';
import { accName, calendar, categories, invoices, liveAccounts, period, save, toast, transactions } from '../state';
import { PeriodBar } from '../components/PeriodBar';
import { Modal } from '../components/Modal';
import { ask } from '../components/Confirm';
import { t } from '../../i18n/pt-BR';

const MAX_CANDIDATES = 30;

/** 6.5: uma linha por fatura do período (pelo vencimento), com total editável e o pagamento escolhido à mão. */
export function Reconcile() {
  const cal = calendar.value, key = period.value;
  const cards = liveAccounts.value.filter(a => a.type === 'credit_card');
  const list = useMemo(() => invoices.value.filter(i => alive(i) && periodOf(i.due_date, cal) === key)
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || (accName.value.get(a.account_id) ?? '').localeCompare(accName.value.get(b.account_id) ?? '', 'pt-BR')),
  [invoices.value, cal, key]);
  const txById = useMemo(() => new Map(transactions.value.map(x => [x.id, x])), [transactions.value]);
  const byInvoice = useMemo(() => {
    const m = new Map<string, { n: number; sum: number }>();
    for (const x of transactions.value) {
      if (!x.invoice_id || !alive(x) || x.excluded) continue;
      const e = m.get(x.invoice_id) ?? { n: 0, sum: 0 };
      e.n++; e.sum -= x.amount_minor; m.set(x.invoice_id, e);
    }
    return m;
  }, [transactions.value]);
  const [adding, setAdding] = useState(false);

  return (
    <div class="stack">
      <PeriodBar />
      <section class="card" aria-labelledby="rec-h">
        <div class="card-head">
          <h2 id="rec-h">{t.rec.title}</h2>
          <button type="button" class="btn primary" disabled={!cards.length} onClick={() => setAdding(true)}>{t.rec.add}</button>
        </div>
        {!cards.length ? <p class="empty">{t.rec.noCards}</p>
          : !list.length ? <p class="empty">{t.rec.empty}</p>
            : <ul class="inv-list" data-testid="invoice-list">{list.map(inv => <InvoiceRow key={`${inv.id}:${inv.total_minor}`} inv={inv} txById={txById} linked={byInvoice.get(inv.id)} />)}</ul>}
      </section>
      {adding && <NewInvoice cards={cards} onClose={() => setAdding(false)} />}
    </div>
  );
}

function payLabel(x: Transaction, total: number) {
  const eq = Math.abs(-x.amount_minor - total) < TOLERANCE_MINOR ? ` · ★ ${t.rec.equal}` : '';
  const pl = x.status === 'planned' ? ` (${t.imp.planned})` : '';
  return `${fmtDateBr(x.posted_date)}${pl} · ${x.description} · ${accName.value.get(x.account_id) ?? '—'} · ${fmtMoney(-x.amount_minor)}${eq}`;
}

function InvoiceRow({ inv, txById, linked }: { inv: Invoice; txById: Map<string, Transaction>; linked?: { n: number; sum: number } }) {
  const card = liveAccounts.value.find(a => a.id === inv.account_id);
  const name = card?.name ?? accName.value.get(inv.account_id) ?? '—';
  const view = invoiceView(inv, txById);
  const [total, setTotalTxt] = useState(toInput(inv.total_minor));
  const [bad, setBad] = useState(false);
  const cands = useMemo(() => paymentCandidates(inv, transactions.value, liveAccounts.value, categories.value, invoices.value),
    [inv, transactions.value, liveAccounts.value, categories.value, invoices.value]);
  const shown = cands.slice(0, MAX_CANDIDATES);
  if (view.payment && !shown.some(c => c.id === view.payment!.id)) shown.unshift(view.payment);
  const partsSum = (inv.parts ?? []).reduce((s, p) => s + p.amount_minor, 0);
  const tid = inv.id;

  async function commitTotal() {
    const v = parseMoney(total);
    if (v == null || v < 0) { setBad(true); return; }
    setBad(false);
    if (v === inv.total_minor) return;
    if (await save('invoices', [setTotal(inv, v, nowIso())])) toast(t.rec.totalSaved);
  }
  async function useCalc() {
    const next = setTotal(inv, null, nowIso());
    if (await save('invoices', [next])) { setTotalTxt(toInput(next.total_minor)); toast(t.rec.totalSaved); }
  }
  async function pick(id: string) {
    const before = inv;
    if (await save('invoices', [linkPayment(inv, id || null, nowIso())]))
      toast(id ? t.rec.linked : t.rec.unlinked, { undo: () => { save('invoices', [{ ...before, updated_at: nowIso() }]); } });
  }
  async function remove() {
    if (!(await ask(t.rec.confirmDelete(name, fmtDateBr(inv.due_date)), { title: t.rec.delete, ok: t.rec.delete, danger: true }))) return;
    const at = nowIso();
    const del = { ...inv, deleted_at: at, updated_at: at };
    if (await save('invoices', [del])) toast(t.rec.deleted, { undo: () => { save('invoices', [{ ...del, deleted_at: null, updated_at: nowIso() }]); } });
  }

  return (
    <li class="invoice" data-testid="invoice" data-state={view.state}>
      <div class="inv-head">
        <div class="grow">
          <strong>{name}</strong>{card?.last4 && <span class="muted"> · final {card.last4}</span>}
          <div class="meta">{t.rec.due} {fmtDateBr(inv.due_date)}{linked && ` · ${t.rec.linkedTx(linked.n, fmtMoney(linked.sum))}`}</div>
        </div>
        <span class={`tag state-${view.state}`} data-testid="invoice-state">{t.rec.states[view.state]}</span>
      </div>
      <div class="inv-grid">
        <label class="field">
          <span>{t.rec.total}</span>
          <input class="input num" inputMode="decimal" aria-label={`${t.rec.total} ${name}`} aria-invalid={bad} value={total}
            onInput={e => setTotalTxt(e.currentTarget.value)} onBlur={commitTotal} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          <small class="muted" data-testid="invoice-total-src">
            {inv.total_manual ? <>{t.rec.manual}{(inv.parts?.length ?? 0) > 0 && <> · <button type="button" class="link" onClick={useCalc}>{t.rec.useCalc} ({fmtMoney(partsSum)})</button></>}</>
              : (inv.parts?.length ?? 0) > 0 ? t.rec.fromParts(inv.parts!.length, fmtMoney(partsSum)) : ''}
          </small>
          {bad && <span class="err">{t.rec.invalidTotal}</span>}
        </label>
        <label class="field pay">
          <span>{t.rec.payment}</span>
          <select class="input" aria-label={`${t.rec.payment} ${name}`} value={inv.payment?.transaction_id ?? ''} onChange={e => pick(e.currentTarget.value)} data-testid={`pay-${tid}`}>
            <option value="">{t.rec.noPayment}</option>
            {shown.map(x => <option key={x.id} value={x.id}>{payLabel(x, inv.total_minor)}</option>)}
          </select>
          <small class="muted">{view.missingPayment ? <span class="err">{t.rec.paymentGone}</span> : cands.length ? t.rec.candidates(cands.length) : t.rec.noCandidates}</small>
        </label>
        <dl class="inv-nums">
          <div><dt>{t.rec.paid}</dt><dd class="num" data-testid="invoice-paid">{view.paid_minor == null ? '—' : fmtMoney(view.paid_minor)}</dd></div>
          <div><dt>{t.rec.diff}</dt><dd class={`num ${view.state === 'diverge' ? 'exp' : ''}`} data-testid="invoice-diff">{view.diff_minor == null ? '—' : fmtMoney(view.diff_minor)}</dd></div>
        </dl>
      </div>
      <div class="row end"><button type="button" class="btn sm ghost danger" onClick={remove}>{t.rec.delete}</button></div>
    </li>
  );
}

/** Data de vencimento sugerida: o dia de vencimento do cartão dentro do período escolhido. */
function suggestDue(card: Account | undefined, key: string): string {
  const { start, end } = periodRange(key, calendar.value);
  const day = card?.credit_card?.due_day;
  if (!day) return '';
  for (const ym of [end.slice(0, 7), start.slice(0, 7)]) {
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    const d = `${ym}-${String(Math.min(day, lastDayOfMonth(y, m))).padStart(2, '0')}`;
    if (d >= start && d <= end) return d;
  }
  return '';
}

function NewInvoice({ cards, onClose }: { cards: Account[]; onClose: () => void }) {
  const [cardId, setCardId] = useState(cards[0].id);
  const [due, setDue] = useState(() => suggestDue(cards[0], period.value));
  const [total, setTotalTxt] = useState('');
  const [err, setErr] = useState('');
  async function submit(e: Event) {
    e.preventDefault();
    if (!due) { setErr(t.rec.dueNeeded); return; }
    const v = parseMoney(total);
    if (v == null || v < 0) { setErr(t.rec.invalidTotal); return; }
    if (findInvoice(invoices.value, cardId, due)) { setErr(t.rec.exists); return; }
    const now = nowIso();
    // sem importação, o total é o informado (6.4.1: total editável)
    const inv: Invoice = { id: newId('ivc'), account_id: cardId, due_date: due, total_minor: v, total_manual: true, parts: [], created_at: now, updated_at: now };
    if (await save('invoices', [inv])) { period.value = periodOf(due, calendar.value); onClose(); }
  }
  return (
    <Modal title={t.rec.newTitle} onClose={onClose} footer={<>
      <button type="button" class="btn" onClick={onClose}>{t.common.cancel}</button>
      <button type="submit" form="inv-form" class="btn primary">{t.common.save}</button>
    </>}>
      <form id="inv-form" class="form" onSubmit={submit} noValidate>
        <label class="field full"><span>{t.rec.card}</span>
          <select class="input" value={cardId} onChange={e => { const id = e.currentTarget.value; setCardId(id); setDue(d => d || suggestDue(cards.find(c => c.id === id), period.value)); }}>
            {cards.map(c => <option key={c.id} value={c.id}>{c.name}{c.last4 ? ` · final ${c.last4}` : ''}</option>)}
          </select>
        </label>
        <label class="field"><span>{t.rec.due}</span><input class="input" type="date" value={due} onInput={e => setDue(e.currentTarget.value)} /></label>
        <label class="field"><span>{t.rec.total}</span><input class="input num" inputMode="decimal" placeholder="0,00" value={total} onInput={e => setTotalTxt(e.currentTarget.value)} /></label>
        {err && <p class="err full" role="alert">{err}</p>}
      </form>
    </Modal>
  );
}
