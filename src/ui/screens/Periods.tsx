import { useState } from 'preact/hooks';
import type { Calendar } from '../../domain/types';
import { currentPeriod, periodLabel, periodTitle, periodRange, shiftKey } from '../../domain/periods';
import { fmtDateBr } from '../../domain/dates';
import { calendar, saveCalendar, toast } from '../state';
import { ask } from '../components/Confirm';
import { t } from '../../i18n/pt-BR';

const range = (key: string, cal: Calendar) => { const r = periodRange(key, cal); return t.period.range(fmtDateBr(r.start), fmtDateBr(r.end)); };

/** Regra do mês-base (6.1.1) e exceções (6.1.2). */
export function Periods() {
  const cal = calendar.value;
  const [day, setDay] = useState(String(cal.rule.start_day));
  const [startIn, setStartIn] = useState(cal.rule.start_in);
  const [ruleErr, setRuleErr] = useState('');
  const cur = currentPeriod(cal);
  const draftRule: Calendar = { ...cal, rule: { start_day: Number(day) || 1, start_in: startIn } };
  const validDay = /^\d+$/.test(day) && Number(day) >= 1 && Number(day) <= 31;

  async function saveRule(e: Event) {
    e.preventDefault();
    if (!validDay) return setRuleErr(t.acc.errDay);
    if (await saveCalendar(draftRule)) toast(t.per.saved);
  }

  // nova exceção
  const [key, setKey] = useState(cur);
  const [label, setLabel] = useState('');
  const def = periodRange(cur, cal);
  const [start, setStart] = useState(def.start);
  const [end, setEnd] = useState(def.end);
  const [ovErr, setOvErr] = useState('');
  const pickKey = (k: string) => { setKey(k); if (/^\d{4}-\d{2}$/.test(k)) { const r = periodRange(k, cal); setStart(r.start); setEnd(r.end); } setOvErr(''); };

  async function addOverride(e: Event) {
    e.preventDefault();
    const list = cal.overrides ?? [];
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return setOvErr('Escolha o mês.');
    if (!start || !end || end <= start) return setOvErr(t.per.errRange);
    if (list.some(o => o.key === key)) return setOvErr(t.per.errKey);
    if (list.some(o => !(end < o.start || start > o.end))) return setOvErr(t.per.errOverlap);
    const ov: NonNullable<Calendar['overrides']>[number] = { key, start, end };
    if (label.trim()) ov.label = label.trim();
    const next = { ...cal, overrides: [...list, ov].sort((a, b) => a.key.localeCompare(b.key)) };
    if (await saveCalendar(next)) { toast(t.per.saved); setLabel(''); }
  }
  async function removeOverride(k: string) {
    if (!(await ask(`Remover a exceção de ${periodLabel(k)}?`, { title: t.per.remove, ok: t.per.remove, danger: true }))) return;
    const before = cal;
    if (await saveCalendar({ ...cal, overrides: (cal.overrides ?? []).filter(o => o.key !== k) })) toast('Exceção removida.', { undo: () => { saveCalendar(before); } });
  }

  const upcoming = [-2, -1, 0, 1, 2, 3].map(n => shiftKey(cur, n));
  return (
    <div class="stack">
      <section class="card" aria-labelledby="rule-h">
        <div class="card-head"><h2 id="rule-h">{t.per.rule}</h2></div>
        <form class="form" onSubmit={saveRule} noValidate>
          <label class="field"><span>{t.per.startDay}</span>
            <input aria-label={t.per.startDay} class="input num" inputMode="numeric" value={day} aria-invalid={!!ruleErr} onInput={e => { setDay(e.currentTarget.value); setRuleErr(''); }} />
            {ruleErr && <p class="err">{ruleErr}</p>}
          </label>
          <label class="field"><span>{t.per.startIn}</span>
            <select aria-label={t.per.startIn} class="input" value={startIn} onChange={e => setStartIn(e.currentTarget.value as typeof startIn)}>
              <option value="previous_month">{t.per.prevMonth}</option>
              <option value="same_month">{t.per.sameMonth}</option>
            </select>
          </label>
          <p class="hint full" data-testid="rule-example">{validDay ? t.per.example(periodLabel(cur), range(cur, draftRule)) : ' '}</p>
          <div class="full row end"><button type="submit" class="btn primary">{t.per.save}</button></div>
        </form>
      </section>

      <section class="card" aria-labelledby="ov-h">
        <div class="card-head"><h2 id="ov-h">{t.per.overrides}</h2></div>
        <p class="hint" style={{ marginTop: 0 }}>{t.per.overridesHint}</p>
        {!!cal.overrides?.length && (
          <ul class="list">
            {cal.overrides.map(o => (
              <li key={o.key}>
                <div class="grow"><strong>{periodTitle(o.key)}</strong>{o.label && <span class="muted"> · {o.label}</span>}
                  <div class="meta">{t.period.range(fmtDateBr(o.start), fmtDateBr(o.end))}</div></div>
                <button type="button" class="btn sm danger" onClick={() => removeOverride(o.key)}>{t.per.remove}</button>
              </li>
            ))}
          </ul>
        )}
        <form class="form" style={{ marginTop: '12px' }} onSubmit={addOverride} noValidate>
          <label class="field"><span>{t.per.key}</span><input aria-label={t.per.key} class="input" type="month" value={key} onInput={e => pickKey(e.currentTarget.value)} /></label>
          <label class="field"><span>{t.per.label}</span><input aria-label={t.per.label} class="input" value={label} onInput={e => setLabel(e.currentTarget.value)} /></label>
          <label class="field"><span>{t.per.start}</span><input aria-label={t.per.start} class="input" type="date" value={start} onInput={e => { setStart(e.currentTarget.value); setOvErr(''); }} /></label>
          <label class="field"><span>{t.per.end}</span><input aria-label={t.per.end} class="input" type="date" value={end} onInput={e => { setEnd(e.currentTarget.value); setOvErr(''); }} /></label>
          {ovErr && <p class="err full" role="alert">{ovErr}</p>}
          <div class="full row end"><button type="submit" class="btn">{t.per.add}</button></div>
        </form>
      </section>

      <section class="card" aria-labelledby="up-h">
        <div class="card-head"><h2 id="up-h">{t.per.list}</h2></div>
        <ul class="list">
          {upcoming.map(k => (
            <li key={k}><span class="grow">{periodTitle(k)}{k === cur && <span class="tag" style={{ marginLeft: '8px' }}>atual</span>}</span>
              <span class="num muted">{range(k, cal)}</span></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
