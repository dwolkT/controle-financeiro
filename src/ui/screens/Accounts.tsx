import { useState } from 'preact/hooks';
import type { Account } from '../../domain/types';
import { alive } from '../../domain/types';
import { newId, nowIso } from '../../domain/ids';
import { Modal } from '../components/Modal';
import { ask } from '../components/Confirm';
import { accounts, liveAccounts, profile, save, toast, transactions } from '../state';
import { t } from '../../i18n/pt-BR';

const TYPES: Account['type'][] = ['checking', 'credit_card', 'savings', 'investment', 'wallet', 'cash'];

export function Accounts() {
  const accs = liveAccounts.value;
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const uses = new Map<string, number>();
  for (const x of transactions.value) if (alive(x)) uses.set(x.account_id, (uses.get(x.account_id) ?? 0) + 1);
  const byId = new Map(accs.map(a => [a.id, a]));

  async function remove(a: Account) {
    const n = uses.get(a.id) ?? 0;
    if (n) { await ask(t.acc.confirmDelete(a.name, n), { title: t.acc.delete, ok: t.common.ok }); return; }
    if (!(await ask(t.acc.confirmDelete(a.name, 0), { title: t.acc.delete, ok: t.acc.delete, danger: true }))) return;
    const now = nowIso();
    const del = { ...a, deleted_at: now, updated_at: now };
    if (await save('accounts', [del])) {
      setEditing(null);
      toast(`“${a.name}” excluída.`, { undo: () => { save('accounts', [{ ...del, deleted_at: null, updated_at: nowIso() }]); } });
    }
  }

  const sorted = [...accs].sort((a, b) => Number(a.active === false) - Number(b.active === false) || a.name.localeCompare(b.name, 'pt-BR'));
  return (
    <section class="card" aria-labelledby="acc-h">
      <div class="card-head">
        <h2 id="acc-h">{t.acc.title}</h2>
        <button type="button" class="btn primary" onClick={() => setEditing('new')}>{t.acc.add}</button>
      </div>
      {!accs.length ? <p class="empty">{t.acc.empty}</p> : (
        <ul class="list" data-testid="acc-list">
          {sorted.map(a => (
            <li key={a.id}>
              <div class="grow">
                <strong>{a.name}</strong>{a.active === false && <span class="tag" style={{ marginLeft: '8px' }}>inativa</span>}
                <div class="meta">
                  {[t.acc.types[a.type], a.institution, a.last4 && `final ${a.last4}`,
                    a.credit_card?.closing_day && `fecha dia ${a.credit_card.closing_day}`,
                    a.credit_card?.due_day && `vence dia ${a.credit_card.due_day}`,
                    a.credit_card?.settlement_account_id && `paga por ${byId.get(a.credit_card.settlement_account_id)?.name ?? '—'}`,
                    uses.get(a.id) && t.acc.inUse(uses.get(a.id)!)].filter(Boolean).join(' · ')}
                </div>
              </div>
              <button type="button" class="btn sm" onClick={() => setEditing(a)} aria-label={`${t.common.edit} ${a.name}`}>{t.common.edit}</button>
            </li>
          ))}
        </ul>
      )}
      {editing && <AccForm acc={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onDelete={remove} />}
    </section>
  );
}

function AccForm({ acc, onClose, onDelete }: { acc?: Account; onClose: () => void; onDelete: (a: Account) => void }) {
  const [name, setName] = useState(acc?.name ?? '');
  const [type, setType] = useState<Account['type']>(acc?.type ?? 'checking');
  const [inst, setInst] = useState(acc?.institution ?? '');
  const [last4, setLast4] = useState(acc?.last4 ?? '');
  const [closing, setClosing] = useState(acc?.credit_card?.closing_day?.toString() ?? '');
  const [due, setDue] = useState(acc?.credit_card?.due_day?.toString() ?? '');
  const [settle, setSettle] = useState(acc?.credit_card?.settlement_account_id ?? '');
  const [inactive, setInactive] = useState(acc?.active === false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const payers = accounts.value.filter(a => alive(a) && a.id !== acc?.id && (a.type === 'checking' || a.type === 'savings' || a.type === 'wallet'));
  const isCard = type === 'credit_card';

  async function submit(e: Event) {
    e.preventDefault();
    const er: Record<string, string> = {};
    const day = (s: string) => (s === '' ? undefined : Number(s));
    const okDay = (s: string) => s === '' || (/^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= 31);
    if (!name.trim()) er.name = t.acc.errName;
    if (last4 && !/^\d{4}$/.test(last4)) er.last4 = 'Use os 4 últimos dígitos.';
    if (isCard && !okDay(closing)) er.closing = t.acc.errDay;
    if (isCard && !okDay(due)) er.due = t.acc.errDay;
    setErrs(er);
    if (Object.keys(er).length) return;
    const now = nowIso();
    const rec: Account = {
      id: acc?.id ?? newId('acc'), name: name.trim(), type, owner_user_id: acc?.owner_user_id ?? profile.value.user_id,
      currency: 'BRL', created_at: acc?.created_at ?? now, updated_at: now,
    };
    if (inst.trim()) rec.institution = inst.trim();
    if (last4) rec.last4 = last4;
    if (isCard) {
      const cc: NonNullable<Account['credit_card']> = {};
      if (day(closing)) cc.closing_day = day(closing);
      if (day(due)) cc.due_day = day(due);
      if (settle) cc.settlement_account_id = settle;
      if (acc?.credit_card?.brand) cc.brand = acc.credit_card.brand;
      rec.credit_card = cc;
    }
    if (inactive) rec.active = false;
    for (const k of ['opening_balance_minor', 'opening_balance_date', 'visibility', 'co_owner_user_ids'] as const) if (acc?.[k] !== undefined) (rec as unknown as Record<string, unknown>)[k] = acc[k];
    if (await save('accounts', [rec])) { toast(t.acc.saved); onClose(); }
  }

  const err = (k: string) => errs[k] && <p class="err">{errs[k]}</p>;
  return (
    <Modal title={acc ? t.acc.edit : t.acc.new} onClose={onClose}
      footer={<>
        {acc && <button type="button" class="btn danger left" onClick={() => onDelete(acc)}>{t.acc.delete}</button>}
        <button type="button" class="btn" onClick={onClose}>{t.common.cancel}</button>
        <button type="submit" form="acc-form" class="btn primary">{t.common.save}</button>
      </>}>
      <form id="acc-form" class="form" onSubmit={submit} noValidate>
        <label class="field full"><span>{t.acc.name}</span>
          <input aria-label={t.acc.name} class="input" value={name} aria-invalid={!!errs.name} onInput={e => setName(e.currentTarget.value)} />{err('name')}
        </label>
        <label class="field"><span>{t.acc.type}</span>
          <select aria-label={t.acc.type} class="input" value={type} onChange={e => setType(e.currentTarget.value as Account['type'])}>
            {TYPES.map(x => <option value={x}>{t.acc.types[x]}</option>)}
          </select>
        </label>
        <label class="field"><span>{t.acc.institution}</span>
          <input aria-label={t.acc.institution} class="input" value={inst} onInput={e => setInst(e.currentTarget.value)} />
        </label>
        <label class="field"><span>{t.acc.last4}</span>
          <input aria-label={t.acc.last4} class="input num" inputMode="numeric" maxLength={4} value={last4} aria-invalid={!!errs.last4} onInput={e => setLast4(e.currentTarget.value.replace(/\D/g, ''))} />{err('last4')}
        </label>
        <div class="field"><span>{t.acc.owner}</span><p style={{ margin: '10px 0 0' }}>{profile.value.display_name || 'Eu'}</p></div>
        {isCard && <>
          <label class="field"><span>{t.acc.closing}</span>
            <input aria-label={t.acc.closing} class="input num" inputMode="numeric" value={closing} aria-invalid={!!errs.closing} onInput={e => setClosing(e.currentTarget.value)} />{err('closing')}
          </label>
          <label class="field"><span>{t.acc.due}</span>
            <input aria-label={t.acc.due} class="input num" inputMode="numeric" value={due} aria-invalid={!!errs.due} onInput={e => setDue(e.currentTarget.value)} />{err('due')}
          </label>
          <label class="field full"><span>{t.acc.settlement}</span>
            <select aria-label={t.acc.settlement} class="input" value={settle} onChange={e => setSettle(e.currentTarget.value)}>
              <option value="">{t.acc.none}</option>
              {payers.map(a => <option value={a.id}>{a.name}</option>)}
            </select>
          </label>
        </>}
        <label class="check full"><input type="checkbox" checked={inactive} onChange={e => setInactive(e.currentTarget.checked)} />{t.acc.inactive}</label>
      </form>
    </Modal>
  );
}
