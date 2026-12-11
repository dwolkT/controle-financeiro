import { useMemo, useRef, useState } from 'preact/hooks';
import type { Household, Plan, PlanItem, Share } from '../../domain/types';
import { alive } from '../../domain/types';
import {
  activePlan, applyAdjustment, buildPlan, evenShares, mapTransactions, memberName, newHousehold, projectionPeriods, projectItems,
  refreshPlan, renameUser, settleAnnual, settleMonthly, sharesOk, type Settlement,
} from '../../domain/common';
import { topCategories, subcategoriesOf } from '../../domain/categories';
import { fmtDateBr, today } from '../../domain/dates';
import { fmtMoney, parseMoney, toInput } from '../../domain/money';
import { newId, nowIso } from '../../domain/ids';
import { currentPeriod, periodShort } from '../../domain/periods';
import { makeHouseholdFile, readHouseholdFile } from '../../storage/householdFile';
import { calendar, categories, goTab, household, liveCategories, others, plans, profile, save, saveHousehold, saveOthers, toast, toastError, transactions } from '../state';
import { ask } from '../components/Confirm';
import { t } from '../../i18n/pt-BR';

const pctTxt = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const parsePct = (s: string) => { const v = Number(s.trim().replace(',', '.')); return s.trim() && Number.isFinite(v) ? v : null; };

function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Fila de gravação do plano: cada mudança é aplicada sobre a versão mais recente (edições rápidas não se sobrescrevem). */
let queue: Promise<unknown> = Promise.resolve();
function updatePlan(id: string, fn: (p: Plan) => Plan, msg?: string) {
  const run = queue.then(async () => {
    const latest = plans.value.find(p => p.id === id);
    if (latest && await save('plans', [fn(latest)]) && msg) toast(msg);
  });
  queue = run.catch(() => {});
  return run;
}

/** 6.7: a casa, o arquivo da casa, as regras, o plano anual e o acerto de Pix. */
export function Common() {
  const h = household.value;
  const [year, setYear] = useState(() => Number(currentPeriod(calendar.value).slice(0, 4)) + (Number(currentPeriod(calendar.value).slice(5)) >= 11 ? 1 : 0));
  const plan = activePlan(plans.value, h?.id, year);
  return (
    <div class="stack">
      <HouseCard h={h} />
      {h && <FileCard h={h} />}
      <RulesCard />
      {h && (
        <section class="card period" aria-label={t.com.yearLabel}>
          <button type="button" class="btn icon" aria-label={t.plan.prevYear} onClick={() => setYear(y => y - 1)}>‹</button>
          <div class="label grow"><strong data-testid="com-year">{t.com.planTitle(year)}</strong>
            <small>{plan?.basis?.from ? t.com.basis(periodShort(plan.basis.from), periodShort(plan.basis.to!), plan.basis.adjustment_pct ?? 0) : t.com.noPlan}</small></div>
          <button type="button" class="btn icon" aria-label={t.plan.nextYear} onClick={() => setYear(y => y + 1)}>›</button>
        </section>
      )}
      {h && (plan ? <><PlanCard h={h} plan={plan} /><SettleCard h={h} plan={plan} /></> : <NewPlan h={h} year={year} />)}
    </div>
  );
}

function HouseCard({ h }: { h?: Household }) {
  const [name, setName] = useState('');
  if (!h) {
    return (
      <section class="card stack" aria-labelledby="hh-h">
        <h2 id="hh-h" style={{ margin: 0 }}>{t.com.house}</h2>
        <p class="muted" style={{ margin: 0 }}>{t.com.houseIntro}</p>
        <div><button type="button" class="btn primary" onClick={() => saveHousehold(newHousehold(profile.value, nowIso()))}>{t.com.createHouse}</button></div>
      </section>
    );
  }
  const me = profile.value.user_id;
  const shares = h.members.every(m => m.default_share_pct != null);
  async function add(e: Event) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const next: Household = { ...h!, members: [...h!.members.map(({ default_share_pct: _d, ...m }) => m), { user_id: newId('usr'), display_name: n, joined_at: nowIso() }], updated_at: nowIso() };
    if (await saveHousehold(next)) { setName(''); toast(t.com.added(n)); }
  }
  async function rename(id: string, v: string) {
    const n = v.trim();
    if (!n || n === memberName(h, id)) return;
    await saveHousehold({ ...h!, members: h!.members.map(m => (m.user_id === id ? { ...m, display_name: n } : m)), updated_at: nowIso() });
  }
  async function setPct(id: string, v: string) {
    const p = parsePct(v);
    if (p == null || p < 0 || p > 100 || h!.members.length !== 2) return;
    await saveHousehold({ ...h!, members: h!.members.map(m => ({ ...m, default_share_pct: m.user_id === id ? p : Math.round((100 - p) * 100) / 100 })), updated_at: nowIso() });
  }
  async function remove(id: string) {
    if (plans.value.some(p => alive(p) && p.participants.some(s => s.user_id === id))) { await ask(t.com.inPlan(memberName(h, id)), { title: t.com.removeMember, ok: t.common.ok }); return; }
    if (!(await ask(t.com.confirmRemove(memberName(h, id)), { title: t.com.removeMember, ok: t.com.removeMember, danger: true }))) return;
    await saveHousehold({ ...h!, members: h!.members.filter(m => m.user_id !== id).map(({ default_share_pct: _d, ...m }) => m), updated_at: nowIso() });
    await saveOthers(others.value.filter(o => o.owner.user_id !== id));
  }
  const imported = new Map(others.value.map(o => [o.owner.user_id, o]));
  return (
    <section class="card" aria-labelledby="hh-h">
      <div class="card-head"><h2 id="hh-h">{t.com.house}</h2><small class="muted">{t.com.defaultSplit}</small></div>
      <ul class="list" data-testid="members">
        {h.members.map(m => (
          <li key={m.user_id}>
            <input class="input grow" style={{ maxWidth: '260px' }} aria-label={t.com.memberName} value={m.display_name} onBlur={e => rename(m.user_id, e.currentTarget.value)} />
            <span class="meta grow">{m.user_id === me ? t.com.you : imported.has(m.user_id) ? t.com.importedAt(fmtDateBr(imported.get(m.user_id)!.imported_at.slice(0, 10))) : t.com.waitingFile}</span>
            {h.members.length === 2 && (
              <label class="row" style={{ gap: '4px' }}><input class="input num" style={{ width: '72px' }} inputMode="decimal" aria-label={`${t.com.sharePct} ${m.display_name}`}
                value={pctTxt(shares ? m.default_share_pct! : evenShares(h.members.map(x => x.user_id)).find(s => s.user_id === m.user_id)!.share_pct)}
                onBlur={e => setPct(m.user_id, e.currentTarget.value)} />%</label>
            )}
            {m.user_id !== me && <button type="button" class="btn sm ghost danger" onClick={() => remove(m.user_id)}>{t.com.removeMember}</button>}
          </li>
        ))}
      </ul>
      <form class="row" style={{ marginTop: 'var(--s-3)' }} onSubmit={add}>
        <input class="input" style={{ maxWidth: '260px' }} placeholder={t.com.personPh} aria-label={t.com.personPh} value={name} onInput={e => setName(e.currentTarget.value)} />
        <button type="submit" class="btn" disabled={!name.trim()}>{t.com.addPerson}</button>
      </form>
    </section>
  );
}

function FileCard({ h }: { h: Household }) {
  const file = useRef<HTMLInputElement>(null);
  const mineShared = useMemo(() => makeHouseholdFile({ owner: { user_id: profile.value.user_id, display_name: memberName(h, profile.value.user_id) }, household: h, transactions: transactions.value, categories: categories.value, now: nowIso(), appVersion: __APP_VERSION__ }),
    [transactions.value, categories.value, h]);
  const count = (mineShared.envelopes[0].transactions as unknown[]).length;
  function exportFile() {
    download(`casa-${memberName(h, profile.value.user_id).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${today()}.json`, { ...mineShared, created_at: nowIso() });
    toast(t.com.exported(count));
  }
  async function importFile(f: File) {
    try {
      const r = readHouseholdFile(JSON.parse(await f.text()));
      if (r.owner.user_id === profile.value.user_id) { toast(t.com.ownFile, { kind: 'error' }); return; }
      const id = r.owner.user_id;
      let hh = h;
      if (!hh.members.some(m => m.user_id === id)) {
        const waiting = hh.members.filter(m => m.user_id !== profile.value.user_id && !others.value.some(o => o.owner.user_id === m.user_id));
        const same = waiting.find(m => m.display_name.toLowerCase() === r.owner.display_name.toLowerCase()) ?? (waiting.length === 1 ? waiting[0] : undefined);
        if (same && await ask(t.com.isThis(r.owner.display_name, same.display_name), { title: t.com.importTitle, ok: t.com.link })) {
          const moved = renameUser(hh, plans.value, same.user_id, id, nowIso());
          hh = moved.household!;
          if (moved.plans.length && !(await save('plans', moved.plans))) return;
        } else {
          hh = { ...hh, members: [...hh.members.map(({ default_share_pct: _d, ...m }) => m), { user_id: id, display_name: r.owner.display_name, joined_at: nowIso() }], updated_at: nowIso() };
        }
        if (!(await saveHousehold(hh))) return;
      }
      const entry = { owner: { ...r.owner, display_name: memberName(hh, id) }, exported_at: r.exported_at, imported_at: nowIso(), source_file: f.name.slice(0, 200), transactions: r.transactions, categories: r.categories };
      if (await saveOthers([...others.value.filter(o => o.owner.user_id !== id), entry])) toast(t.com.imported(memberName(hh, id), r.transactions.length));
    } catch (e) { toastError(e); }
  }
  return (
    <section class="card stack" aria-labelledby="hf-h">
      <h2 id="hf-h" style={{ margin: 0 }}>{t.com.fileTitle}</h2>
      <p class="muted" style={{ margin: 0 }}>{t.com.fileIntro}</p>
      <div class="row">
        <button type="button" class="btn" onClick={exportFile} data-testid="export-house">{t.com.exportFile(count)}</button>
        <button type="button" class="btn" onClick={() => file.current?.click()}>{t.com.importFile}</button>
        <input ref={file} type="file" accept="application/json,.json" class="sr-only" tabIndex={-1} aria-label={t.com.importFile} data-testid="import-house"
          onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) importFile(f); }} />
      </div>
      {others.value.map(o => (
        <p key={o.owner.user_id} class="hint" style={{ margin: 0 }} data-testid="other-data">
          {t.com.otherData(o.owner.display_name, o.transactions.length, fmtDateBr(o.exported_at.slice(0, 10)))}
        </p>
      ))}
      <p class="hint" style={{ margin: 0 }}>{t.com.privacy}</p>
    </section>
  );
}

function RulesCard() {
  const cats = liveCategories.value;
  const names: string[] = [];
  for (const c of topCategories(cats)) {
    if (c.shared_by_default) names.push(c.name);
    for (const s of subcategoriesOf(cats, c.id)) if (s.shared_by_default !== undefined && s.shared_by_default !== !!c.shared_by_default) names.push(`${c.name} · ${s.name}${s.shared_by_default ? '' : ` (${t.com.notShared})`}`);
  }
  return (
    <section class="card" aria-labelledby="rules-h">
      <div class="card-head"><h2 id="rules-h">{t.com.rules}</h2><button type="button" class="btn sm" onClick={() => goTab('categories')}>{t.com.editRules}</button></div>
      <p style={{ margin: 0 }} data-testid="rules">{names.length ? names.join(', ') : t.com.noRules}</p>
      <p class="hint">{t.com.rulesHint}</p>
    </section>
  );
}

function useProjection() {
  const cal = calendar.value, ref = currentPeriod(cal), keys = projectionPeriods(ref, cal);
  const sets = [{ user_id: profile.value.user_id, transactions: transactions.value },
    ...others.value.map(o => ({ user_id: o.owner.user_id, transactions: mapTransactions({ user_id: o.owner.user_id, transactions: o.transactions, categories: o.categories }, categories.value) }))];
  const items = projectItems(sets, categories.value, cal, ref);
  return { items, basis: { from: keys[0], to: keys[keys.length - 1], months: keys.length } };
}

function NewPlan({ h, year }: { h: Household; year: number }) {
  const [pct, setPct] = useState('0');
  const p = parsePct(pct);
  const { items, basis } = useProjection();
  const prev = activePlan(plans.value, h.id, year - 1);
  async function create(fromPrev: boolean) {
    const now = nowIso();
    const plan: Plan = fromPrev && prev
      ? { ...applyAdjustment({ ...prev, id: newId('plan'), year, items: prev.items.map(i => ({ ...i, id: newId('pit') })), created_at: now }, p ?? 0, now) }
      : buildPlan(h, year, items, basis, p ?? 0, now);
    if (await save('plans', [plan])) toast(t.com.planCreated(year));
  }
  return (
    <section class="card stack" data-testid="new-plan">
      <p style={{ margin: 0 }}>{t.com.noPlanYear(year)}</p>
      <p class="muted" style={{ margin: 0 }}>{items.length ? t.com.projection(items.length, periodShort(basis.from), periodShort(basis.to), fmtMoney(items.reduce((s, i) => s + i.history_avg_minor, 0))) : t.com.noHistory}</p>
      <div class="row">
        <label class="field" style={{ width: '130px' }}><span>{t.plan.adjust}</span>
          <input class="input num" inputMode="decimal" aria-label={t.com.adjustLabel} aria-invalid={p == null} value={pct} onInput={e => setPct(e.currentTarget.value)} /></label>
        <button type="button" class="btn primary" style={{ alignSelf: 'flex-end' }} disabled={p == null} onClick={() => create(false)}>{t.com.generate}</button>
        {prev && <button type="button" class="btn" style={{ alignSelf: 'flex-end' }} disabled={p == null} onClick={() => create(true)}>{t.com.repeatPrev(year - 1)}</button>}
      </div>
    </section>
  );
}

function PlanCard({ h, plan }: { h: Household; plan: Plan }) {
  const [pct, setPct] = useState(pctTxt(plan.basis?.adjustment_pct ?? 0));
  const [label, setLabel] = useState('');
  const { items, basis } = useProjection();
  const two = plan.participants.length === 2;
  const now = nowIso;
  const setItem = (id: string, patch: Partial<PlanItem> | ((i: PlanItem) => PlanItem)) =>
    updatePlan(plan.id, p => ({ ...p, updated_at: now(), items: p.items.map(i => (i.id === id ? (typeof patch === 'function' ? patch(i) : { ...i, ...patch }) : i)) }));
  async function addItem(e: Event) {
    e.preventDefault();
    const l = label.trim();
    if (!l) return;
    await updatePlan(plan.id, p => ({ ...p, updated_at: now(), items: [...p.items, { id: newId('pit'), label: l.slice(0, 120), origin: 'manual', monthly_minor: 0, edited: true, payer_user_id: null }] }));
    setLabel('');
  }
  async function removeItem(i: PlanItem) {
    if (!(await ask(t.com.confirmItem(i.label), { title: t.com.removeItem, ok: t.com.removeItem, danger: true }))) return;
    const before = plans.value.find(p => p.id === plan.id)!;
    await updatePlan(plan.id, p => ({ ...p, updated_at: now(), items: p.items.filter(x => x.id !== i.id) }));
    toast(t.com.itemRemoved, { undo: () => { save('plans', [{ ...before, updated_at: nowIso() }]); } });
  }
  function adjust() {
    const p = parsePct(pct);
    if (p == null || p === (plan.basis?.adjustment_pct ?? 0)) return;
    updatePlan(plan.id, x => applyAdjustment(x, p, now()), t.com.adjusted(pctTxt(p)));
  }
  function setPlanShare(v: string) {
    const p = parsePct(v);
    if (p == null || p < 0 || p > 100 || !two) return;
    const [a, b] = plan.participants;
    const next: Share[] = [{ user_id: a.user_id, share_pct: p }, { user_id: b.user_id, share_pct: Math.round((100 - p) * 100) / 100 }];
    if (sharesOk(next)) updatePlan(plan.id, x => ({ ...x, participants: next, updated_at: now() }));
  }
  const total = plan.items.reduce((s, i) => s + i.monthly_minor, 0);
  return (
    <section class="card" aria-labelledby="plan-items-h">
      <div class="card-head">
        <h2 id="plan-items-h">{t.com.items}</h2>
        <div class="row">
          <label class="row" style={{ gap: '4px' }}>{t.plan.adjust}<input class="input num" style={{ width: '72px' }} inputMode="decimal" aria-label={t.com.adjustLabel} value={pct}
            onInput={e => setPct(e.currentTarget.value)} onBlur={adjust} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
          <button type="button" class="btn sm" onClick={() => updatePlan(plan.id, p => refreshPlan(p, items, basis, now()), t.com.refreshed)}>{t.com.refresh}</button>
        </div>
      </div>
      {two && (
        <p class="row" style={{ margin: '0 0 var(--s-3)' }}>
          <span>{t.com.planSplit}</span>
          <label class="row" style={{ gap: '4px' }}>{memberName(h, plan.participants[0].user_id)}
            <input class="input num" style={{ width: '72px' }} inputMode="decimal" aria-label={`${t.com.sharePct} ${memberName(h, plan.participants[0].user_id)} (plano)`}
              value={pctTxt(plan.participants[0].share_pct)} onBlur={e => setPlanShare(e.currentTarget.value)} />%</label>
          <span class="muted">· {memberName(h, plan.participants[1].user_id)} {pctTxt(plan.participants[1].share_pct)}%</span>
        </p>
      )}
      <div class="com-grid" role="table" aria-label={t.com.items} data-testid="plan-items">
        <div class="com-row head" role="row">
          <span role="columnheader">{t.com.item}</span><span role="columnheader" class="num">{t.com.avg}</span><span role="columnheader" class="num">{t.com.monthly}</span>
          <span role="columnheader">{t.com.payer}</span><span role="columnheader">{t.com.split}</span><span role="columnheader" />
        </div>
        {plan.items.map(i => <ItemRow key={`${i.id}:${i.monthly_minor}:${i.label}`} h={h} plan={plan} i={i} setItem={setItem} onRemove={() => removeItem(i)} />)}
        <div class="com-row total" role="row"><span role="cell">{t.com.totalMonthly}</span><span role="cell" /><span role="cell" class="num" data-testid="plan-total">{fmtMoney(total)}</span></div>
      </div>
      <form class="row" style={{ marginTop: 'var(--s-3)' }} onSubmit={addItem}>
        <input class="input" style={{ maxWidth: '300px' }} placeholder={t.com.itemPh} aria-label={t.com.itemPh} value={label} onInput={e => setLabel(e.currentTarget.value)} />
        <button type="submit" class="btn" disabled={!label.trim()}>{t.com.addItem}</button>
      </form>
    </section>
  );
}

function ItemRow({ h, plan, i, setItem, onRemove }: { h: Household; plan: Plan; i: PlanItem; setItem: (id: string, p: Partial<PlanItem> | ((i: PlanItem) => PlanItem)) => void; onRemove: () => void }) {
  const [v, setV] = useState(toInput(i.monthly_minor));
  const [lab, setLab] = useState(i.label);
  const [bad, setBad] = useState(false);
  const two = plan.participants.length === 2;
  const own = i.share_override && sharesOk(i.share_override) ? i.share_override : null;
  const first = plan.participants[0]?.user_id;
  const commitValue = () => {
    const m = parseMoney(v);
    if (m == null || m < 0) { setBad(true); return; }
    setBad(false);
    if (m !== i.monthly_minor) setItem(i.id, { monthly_minor: m, edited: true });
  };
  const setSplit = (txt: string) => {
    if (!two) return;
    if (!txt.trim()) { setItem(i.id, x => { const { share_override: _s, ...rest } = x; return rest; }); return; }
    const p = parsePct(txt);
    if (p == null || p < 0 || p > 100) return;
    setItem(i.id, { share_override: [{ user_id: first, share_pct: p }, { user_id: plan.participants[1].user_id, share_pct: Math.round((100 - p) * 100) / 100 }] });
  };
  return (
    <div class={`com-row ${i.payer_user_id ? '' : 'nopayer'}`} role="row" data-testid="plan-item">
      <span role="cell" class="name">
        {i.origin === 'manual'
          ? <input class="input" aria-label={t.com.itemName} value={lab} onInput={e => setLab(e.currentTarget.value)} onBlur={() => { const l = lab.trim(); if (l && l !== i.label) setItem(i.id, { label: l.slice(0, 120) }); }} />
          : <span>{i.label}</span>}
        {i.edited && i.origin !== 'manual' && <span class="tag">{t.com.editedTag}</span>}
        {i.origin === 'manual' && <span class="tag">{t.com.manualTag}</span>}
      </span>
      <span role="cell" class="num muted" data-label={t.com.avg}>{i.history_avg_minor ? fmtMoney(i.history_avg_minor) : '—'}</span>
      <span role="cell" data-label={t.com.monthly}><input class="input num" inputMode="decimal" aria-label={`${t.com.monthly}: ${i.label}`} aria-invalid={bad} value={v}
        onInput={e => setV(e.currentTarget.value)} onBlur={commitValue} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></span>
      <span role="cell" data-label={t.com.payer}>
        <select class="input" aria-label={`${t.com.payer}: ${i.label}`} value={i.payer_user_id ?? ''} onChange={e => setItem(i.id, { payer_user_id: e.currentTarget.value || null })}>
          <option value="">{t.com.noPayer}</option>
          {plan.participants.map(s => <option key={s.user_id} value={s.user_id}>{memberName(h, s.user_id)}</option>)}
        </select>
      </span>
      <span role="cell" data-label={t.com.split}>
        {two ? <label class="row" style={{ gap: '4px' }}><input class="input num" style={{ width: '64px' }} inputMode="decimal" placeholder={pctTxt(plan.participants[0].share_pct)}
          aria-label={`${t.com.split} (${memberName(h, first)} %): ${i.label}`} defaultValue={own ? pctTxt(own.find(s => s.user_id === first)?.share_pct ?? 0) : ''} onBlur={e => setSplit(e.currentTarget.value)} />
          <small class="muted">{own ? t.com.ownSplit : t.com.planDefault}</small></label> : <small class="muted">{own ? t.com.ownSplit : t.com.planDefault}</small>}
      </span>
      <span role="cell"><button type="button" class="btn sm ghost" aria-label={`${t.com.removeItem}: ${i.label}`} onClick={onRemove}>✕</button></span>
    </div>
  );
}

function SettleCard({ h, plan }: { h: Household; plan: Plan }) {
  const m = settleMonthly(plan), a = settleAnnual(plan);
  const pixLine = (s: Settlement, i: number) => s.pix[i];
  return (
    <section class="card" aria-labelledby="settle-h" data-testid="settle">
      <div class="card-head"><h2 id="settle-h">{t.com.settle}</h2><small class="muted">{t.com.totalPlan(fmtMoney(m.total), fmtMoney(a.total))}</small></div>
      <div class="table-wrap">
        <table class="plan-totals settle">
          <thead><tr><th scope="col">{t.com.person}</th><th scope="col" class="num">{t.com.share}</th><th scope="col" class="num">{t.com.paysDirect}</th><th scope="col" class="num">{t.com.balance}</th></tr></thead>
          <tbody>{m.members.map(x => (
            <tr key={x.user_id}><th scope="row">{memberName(h, x.user_id)}</th><td class="num" data-label={t.com.share}>{fmtMoney(x.share)}</td><td class="num" data-label={t.com.paysDirect}>{fmtMoney(x.paid)}</td>
              <td class={`num ${x.balance > 0 ? 'exp' : x.balance < 0 ? 'inc' : ''}`} data-label={t.com.balance}>{x.balance > 0 ? '+' : ''}{fmtMoney(x.balance)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div class="pix" data-testid="pix">
        {m.pix.length ? m.pix.map((p, i) => (
          <p key={i} class="pix-line"><strong>{t.com.pix(memberName(h, p.from), fmtMoney(p.amount), memberName(h, p.to))}</strong>
            {pixLine(a, i) && <span class="muted"> {t.com.pixYear(fmtMoney(pixLine(a, i).amount))}</span>}</p>
        )) : <p class="pix-line">{t.com.noPix}</p>}
      </div>
      {m.unassigned.length > 0 && <p class="err" role="note" data-testid="unassigned">{t.com.unassigned(m.unassigned.length, fmtMoney(m.unassigned_total), m.unassigned.map(i => i.label).join(', '))}</p>}
    </section>
  );
}
