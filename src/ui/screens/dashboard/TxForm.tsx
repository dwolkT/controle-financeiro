import { useState } from 'preact/hooks';
import type { Transaction } from '../../../domain/types';
import { defaultDirection, signedAmount } from '../../../domain/transactions';
import { FALLBACK_CATEGORY, subcategoriesOf, topCategories } from '../../../domain/categories';
import { parseMoney, toInput } from '../../../domain/money';
import { newId, nowIso } from '../../../domain/ids';
import { today } from '../../../domain/dates';
import { periodRange } from '../../../domain/periods';
import { Modal } from '../../components/Modal';
import { calendar, catIndex, liveAccounts, liveCategories, period, profile, save, toast } from '../../state';
import { t } from '../../../i18n/pt-BR';

type SharedMode = 'auto' | 'yes' | 'no';

/** Novo lançamento ou edição. Na edição, o registro é substituído (sem misturar campos antigos). */
export function TxForm({ tx, onClose, onDelete }: { tx?: Transaction; onClose: () => void; onDelete?: (t: Transaction) => void }) {
  const idx = catIndex.value;
  const accs = liveAccounts.value.filter(a => a.active !== false || a.id === tx?.account_id);
  const cats = liveCategories.value;
  // data padrão: hoje se estiver no período aberto; senão o fim do período
  const { start, end } = periodRange(period.value, calendar.value);
  const td = today();
  const defDate = td >= start && td <= end ? td : end < td ? end : start;
  const [dir, setDir] = useState<'out' | 'in'>(tx ? (tx.amount_minor < 0 ? 'out' : 'in') : 'out');
  const [amount, setAmount] = useState(tx ? toInput(tx.amount_minor) : '');
  const [desc, setDesc] = useState(tx?.description ?? '');
  const [date, setDate] = useState(tx?.posted_date ?? defDate);
  const [acc, setAcc] = useState(tx?.account_id ?? accs[0]?.id ?? '');
  const [cat, setCat] = useState(tx?.category_id ?? FALLBACK_CATEGORY);
  const [sub, setSub] = useState(tx?.subcategory_id ?? '');
  const [planned, setPlanned] = useState(tx ? tx.status === 'planned' : false);
  const [shared, setShared] = useState<SharedMode>(tx?.shared?.source === 'manual' ? (tx.shared.is_shared ? 'yes' : 'no') : 'auto');
  const [excluded, setExcluded] = useState(!!tx?.excluded);
  const [notes, setNotes] = useState(tx?.notes ?? '');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const subs = subcategoriesOf(cats, cat);

  const pickCat = (id: string) => { setCat(id); setSub(''); if (!tx) setDir(defaultDirection(id, idx)); };

  async function submit(e: Event) {
    e.preventDefault();
    const v = parseMoney(amount);
    const errors: Record<string, string> = {};
    if (!desc.trim()) errors.desc = t.form.errDescription;
    if (v === null || v === 0) errors.amount = t.form.errAmount;
    if (!acc) errors.acc = t.form.errAccount;
    setErrs(errors);
    if (Object.keys(errors).length) return;
    const now = nowIso();
    const rec: Transaction = {
      id: tx?.id ?? newId('tx'),
      owner_user_id: tx?.owner_user_id ?? profile.value.user_id,
      account_id: acc, posted_date: date, description: desc.trim(),
      amount_minor: signedAmount(v!, dir), currency: 'BRL', status: planned ? 'planned' : 'posted',
      category_id: cat, created_at: tx?.created_at ?? now, updated_at: now,
    };
    if (sub) rec.subcategory_id = sub;
    if (shared !== 'auto') rec.shared = { is_shared: shared === 'yes', source: 'manual' };
    if (excluded) rec.excluded = true;
    if (notes.trim()) rec.notes = notes.trim();
    // campos que o formulário não edita são preservados
    if (tx) for (const k of ['purchase_date', 'period_override', 'description_raw', 'tags', 'installment', 'invoice_id', 'linked_transaction_id', 'linked_movement_id', 'visibility', 'import'] as const) {
      if (tx[k] !== undefined) (rec as unknown as Record<string, unknown>)[k] = tx[k];
    }
    setBusy(true);
    const ok = await save('transactions', [rec]);
    setBusy(false);
    if (ok) { toast(t.form.saved); onClose(); }
  }

  const id = (s: string) => `txf-${s}`;
  return (
    <Modal title={tx ? t.form.editTx : t.form.newTx} onClose={onClose}
      footer={<>
        {tx && onDelete && <button type="button" class="btn danger left" onClick={() => onDelete(tx)}>{t.form.delete}</button>}
        <button type="button" class="btn" onClick={onClose}>{t.form.cancel}</button>
        <button type="submit" form="tx-form" class="btn primary" disabled={busy}>{t.form.save}</button>
      </>}>
      <form id="tx-form" class="form" onSubmit={submit} noValidate>
        <div class="full seg" role="group" aria-label="Direção">
          <button type="button" aria-pressed={dir === 'out'} onClick={() => setDir('out')}>{t.form.out}</button>
          <button type="button" aria-pressed={dir === 'in'} onClick={() => setDir('in')}>{t.form.in}</button>
        </div>
        <label class="field"><span>{t.form.amount}</span>
          <input aria-label={t.form.amount} id={id('amount')} class="input num" inputMode="decimal" autoComplete="off" value={amount} placeholder="0,00"
            aria-invalid={!!errs.amount} aria-describedby={errs.amount ? id('amount-e') : undefined} onInput={e => setAmount(e.currentTarget.value)} />
          {errs.amount && <p class="err" id={id('amount-e')}>{errs.amount}</p>}
        </label>
        <label class="field"><span>{t.form.date}</span>
          <input aria-label={t.form.date} class="input" type="date" required value={date} onInput={e => setDate(e.currentTarget.value || date)} />
        </label>
        <label class="field full"><span>{t.form.description}</span>
          <input aria-label={t.form.description} class="input" value={desc} autoComplete="off" aria-invalid={!!errs.desc} aria-describedby={errs.desc ? id('desc-e') : undefined} onInput={e => setDesc(e.currentTarget.value)} />
          {errs.desc && <p class="err" id={id('desc-e')}>{errs.desc}</p>}
        </label>
        <label class="field full"><span>{t.form.account}</span>
          <select aria-label={t.form.account} class="input" value={acc} aria-invalid={!!errs.acc} onChange={e => setAcc(e.currentTarget.value)}>
            {!accs.length && <option value="">{t.tx.noAccounts}</option>}
            {accs.map(a => <option value={a.id}>{a.name}</option>)}
          </select>
          {errs.acc && <p class="err">{errs.acc}</p>}
        </label>
        <label class="field"><span>{t.form.category}</span>
          <select aria-label={t.form.category} class="input" value={cat} onChange={e => pickCat(e.currentTarget.value)}>
            {topCategories(cats).map(c => <option value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label class="field"><span>{t.form.subcategory}</span>
          <select aria-label={t.form.subcategory} class="input" value={sub} disabled={!subs.length} onChange={e => setSub(e.currentTarget.value)}>
            <option value="">{t.tx.none}</option>
            {subs.map(c => <option value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label class="field"><span>{t.form.shared}</span>
          <select aria-label={t.form.shared} class="input" value={shared} onChange={e => setShared(e.currentTarget.value as SharedMode)}>
            <option value="auto">{t.form.sharedAuto}</option>
            <option value="yes">{t.form.sharedYes}</option>
            <option value="no">{t.form.sharedNo}</option>
          </select>
        </label>
        <div class="field">
          <label class="check"><input type="checkbox" checked={planned} onChange={e => setPlanned(e.currentTarget.checked)} />{t.form.planned}</label>
          <label class="check"><input type="checkbox" checked={excluded} onChange={e => setExcluded(e.currentTarget.checked)} />{t.form.excluded}</label>
        </div>
        <label class="field full"><span>{t.form.notes}</span>
          <textarea aria-label={t.form.notes} class="input" value={notes} onInput={e => setNotes(e.currentTarget.value)} />
        </label>
      </form>
    </Modal>
  );
}
