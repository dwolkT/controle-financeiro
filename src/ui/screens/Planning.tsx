import { useMemo, useState } from 'preact/hooks';
import type { Budget, Category } from '../../domain/types';
import { budgetFor, emptyBudget, findLine, historyAverage, plannedTotals, repeatBudget, setLine, type PlannedTotals } from '../../domain/budget';
import { kindOf, subcategoriesOf, topCategories } from '../../domain/categories';
import { fmtMoney, parseMoney, toInput } from '../../domain/money';
import { nowIso } from '../../domain/ids';
import { currentPeriod, MONTH_NAMES } from '../../domain/periods';
import { budgets, calendar, catIndex, liveCategories, period, save, toast, transactions } from '../state';
import { Modal } from '../components/Modal';
import { t } from '../../i18n/pt-BR';

type Kind = 'income' | 'expense' | 'investment';
const KINDS: Kind[] = ['income', 'expense', 'investment'];
const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

type Put = (b: Budget | ((latest: Budget) => Budget), id?: string, msg?: string) => Promise<void>;
let queue: Promise<unknown> = Promise.resolve();
/** Grava em fila; a mudança é aplicada sobre a versão mais recente do orçamento (edições rápidas não se sobrescrevem). */
const put: Put = (b, id, msg) => {
  const run = queue.then(async () => {
    let rec: Budget | undefined;
    if (typeof b === 'function') { const latest = budgets.value.find(x => x.id === id); if (!latest) return; rec = b(latest); } else rec = b;
    if (await save('budgets', [rec]) && msg) toast(msg);
  });
  queue = run.catch(() => {});
  return run;
};

/** Soma do ano (12 meses-base, com exceções). */
function annual(b: Budget | undefined, idx = catIndex.value): PlannedTotals | null {
  if (!b) return null;
  const tot = { income: 0, expense: 0, investment: 0, balance: 0 };
  for (const m of MONTHS) { const p = plannedTotals(b, `${b.year}-${m}`, idx)!; tot.income += p.income; tot.expense += p.expense; tot.investment += p.investment; }
  tot.balance = tot.income - tot.expense - tot.investment;
  return tot;
}

/** 6.6: orçamento por categoria, coluna do ano seguinte, "Repetir" com reajuste e totais planejados. */
export function Planning() {
  const [year, setYear] = useState(() => Number(period.value.slice(0, 4)));
  const cur = budgetFor(budgets.value, year), next = budgetFor(budgets.value, year + 1), prev = budgetFor(budgets.value, year - 1);
  const cats = liveCategories.value, idx = catIndex.value;
  const avg = useMemo(() => historyAverage(transactions.value, idx, calendar.value, currentPeriod(calendar.value)), [transactions.value, idx, calendar.value]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [overrides, setOverrides] = useState<{ cat: Category; sub: Category | null } | null>(null);


  const tops = topCategories(cats).filter(c => kindOf(c.id, idx) !== 'transfer');
  return (
    <div class="stack">
      <section class="card period" aria-label={t.plan.yearLabel}>
        <button type="button" class="btn icon" aria-label={t.plan.prevYear} onClick={() => setYear(y => y - 1)}>‹</button>
        <div class="label grow"><strong data-testid="plan-year">{t.plan.title(year)}</strong>
          <small>{cur ? (cur.derived_from ? t.plan.derived(cur.derived_from.year!, cur.derived_from.adjustment_pct ?? 0) : t.plan.active) : t.plan.none(year)}</small></div>
        <button type="button" class="btn icon" aria-label={t.plan.nextYear} onClick={() => setYear(y => y + 1)}>›</button>
      </section>

      <div class="grid2">
        <YearCard year={year} b={cur} from={prev} onCreate={put} />
        <YearCard year={year + 1} b={next} from={cur} onCreate={put} />
      </div>

      <section class="card" aria-labelledby="plan-h">
        <div class="card-head"><h2 id="plan-h">{t.plan.byCategory}</h2><small class="muted">{t.plan.monthlyHint}</small></div>
        <div class="plan-grid" role="table" aria-label={t.plan.byCategory}>
          <div class="plan-row head" role="row">
            <span role="columnheader" class="c-name">{t.plan.category}</span><span role="columnheader" class="num">{t.plan.avg}</span>
            <span role="columnheader" class="num">{year}</span><span role="columnheader" class="num">{year + 1}</span><span role="columnheader" />
          </div>
          {KINDS.map(k => (
            <div key={k} role="rowgroup" data-testid={`plan-${k}`}>
              <div class="plan-kind" role="row"><span role="cell">{t.breakdown[k]}</span></div>
              {tops.filter(c => kindOf(c.id, idx) === k).map(c => {
                const subs = subcategoriesOf(cats, c.id);
                const isOpen = open.has(c.id) || subs.some(s => findLine(cur, c.id, s.id) || findLine(next, c.id, s.id));
                return (
                  <div key={c.id}>
                    <Row cat={c} sub={null} cur={cur} next={next} avg={avg.get(c.id)} put={put} onOverrides={() => setOverrides({ cat: c, sub: null })}
                      toggle={subs.length ? { open: isOpen, onClick: () => setOpen(s => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; }) } : undefined} />
                    {isOpen && subs.map(s => <Row key={s.id} cat={c} sub={s} cur={cur} next={next} avg={avg.get(`${c.id}/${s.id}`)} put={put} onOverrides={() => setOverrides({ cat: c, sub: s })} />)}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      <Totals year={year} cur={cur} next={next} />
      {overrides && cur && <Overrides b={cur} cat={overrides.cat} sub={overrides.sub} onClose={() => setOverrides(null)} put={put} />}
    </div>
  );
}

function YearCard({ year, b, from, onCreate }: { year: number; b?: Budget; from?: Budget; onCreate: Put }) {
  const [pct, setPct] = useState('0');
  if (b) {
    const tot = plannedTotals(b, null, catIndex.value)!;
    return (
      <section class="card" data-testid={`year-${year}`}>
        <h3 style={{ margin: 0 }}>{t.plan.title(year)}</h3>
        <p class="muted" style={{ margin: 'var(--s-1) 0 0' }}>{t.plan.lines(b.lines.length)} · {t.plan.balanceMonthly} <span class="num">{fmtMoney(tot.balance)}</span></p>
      </section>
    );
  }
  const p = Number(pct.replace(',', '.'));
  const okPct = Number.isFinite(p) && p > -100 && p < 1000;
  return (
    <section class="card stack" data-testid={`year-${year}`}>
      <div><h3 style={{ margin: 0 }}>{t.plan.title(year)}</h3><p class="muted" style={{ margin: 'var(--s-1) 0 0' }}>{t.plan.none(year)}</p></div>
      {from && (
        <div class="row">
          <label class="field" style={{ width: '120px' }}><span>{t.plan.adjust}</span>
            <input class="input num" inputMode="decimal" aria-label={`${t.plan.adjust} ${year}`} aria-invalid={!okPct} value={pct} onInput={e => setPct(e.currentTarget.value)} /></label>
          <button type="button" class="btn primary" style={{ alignSelf: 'flex-end' }} disabled={!okPct}
            onClick={() => onCreate(repeatBudget(from, year, p, nowIso()), undefined, t.plan.repeated(from.year, year))}>{t.plan.repeat(from.year)}</button>
        </div>
      )}
      <div><button type="button" class="btn" onClick={() => onCreate(emptyBudget(year, nowIso()))}>{t.plan.fromScratch}</button></div>
    </section>
  );
}

function MoneyCell({ b, cat, sub, label, put }: { b?: Budget; cat: string; sub: string | null; label: string; put: Put }) {
  const line = findLine(b, cat, sub);
  const [txt, setTxt] = useState(line ? toInput(line.monthly_minor) : '');
  const [bad, setBad] = useState(false);
  if (!b) return <span class="muted num plan-cell">—</span>;
  const commit = () => {
    const v = txt.trim() ? parseMoney(txt) : 0;
    if (v == null || v < 0) { setBad(true); return; }
    setBad(false);
    if (v === (line?.monthly_minor ?? 0)) return;
    put(latest => setLine(latest, cat, sub, v, nowIso()), b.id);
  };
  return <input class="input num plan-cell" inputMode="decimal" placeholder="0,00" aria-label={label} aria-invalid={bad} value={txt}
    onInput={e => setTxt(e.currentTarget.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

function Row({ cat, sub, cur, next, avg, put, onOverrides, toggle }: {
  cat: Category; sub: Category | null; cur?: Budget; next?: Budget; avg?: number; put: Put; onOverrides: () => void;
  toggle?: { open: boolean; onClick: () => void };
}) {
  const name = sub ? sub.name : cat.name;
  const sid = sub?.id ?? null;
  const lc = findLine(cur, cat.id, sid), ln = findLine(next, cat.id, sid);
  const ov = lc?.month_overrides ? Object.keys(lc.month_overrides).length : 0;
  const year = cur?.year;
  return (
    <div class={`plan-row ${sub ? 'sub' : ''}`} role="row" data-testid={`plan-row-${sid ?? cat.id}`}>
      <span role="cell" class="name">
        {toggle ? <button type="button" class="toggle" aria-expanded={toggle.open} aria-label={`${toggle.open ? t.breakdown.collapse : t.breakdown.expand}: ${name}`} onClick={toggle.onClick}>{toggle.open ? '▾' : '▸'}</button> : <span class="toggle" />}
        {!sub && <span class="dot" style={{ background: cat.color }} />}<span>{name}</span>
      </span>
      <span role="cell" class="num muted plan-cell">{avg ? fmtMoney(avg) : '—'}</span>
      <span role="cell"><MoneyCell key={`${cur?.id}:${lc?.monthly_minor}`} b={cur} cat={cat.id} sub={sid} label={`${name} ${year ?? ''}`.trim()} put={put} /></span>
      <span role="cell"><MoneyCell key={`${next?.id}:${ln?.monthly_minor}`} b={next} cat={cat.id} sub={sid} label={`${name} ${next?.year ?? ''}`.trim()} put={put} /></span>
      <span role="cell">{cur && <button type="button" class={`btn sm ghost ${ov ? 'has' : ''}`} aria-label={`${t.plan.byMonth}: ${name}`} title={t.plan.byMonth} onClick={onOverrides}>{ov ? `${ov}✱` : '⋯'}</button>}</span>
    </div>
  );
}

function Overrides({ b, cat, sub, onClose, put }: { b: Budget; cat: Category; sub: Category | null; onClose: () => void; put: Put }) {
  const line = findLine(b, cat.id, sub?.id ?? null);
  const base = line?.monthly_minor ?? 0;
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(MONTHS.map(m => [m, line?.month_overrides?.[m] != null ? toInput(line.month_overrides[m]) : ''])));
  const [err, setErr] = useState('');
  function submit(e: Event) {
    e.preventDefault();
    const o: Record<string, number> = {};
    for (const m of MONTHS) {
      if (!vals[m].trim()) continue;
      const v = parseMoney(vals[m]);
      if (v == null || v < 0) { setErr(t.plan.invalid(MONTH_NAMES[+m - 1])); return; }
      if (v !== base) o[m] = v;
    }
    put(latest => setLine(latest, cat.id, sub?.id ?? null, findLine(latest, cat.id, sub?.id ?? null)?.monthly_minor ?? base, nowIso(), Object.keys(o).length ? o : null), b.id, t.plan.overridesSaved);
    onClose();
  }
  return (
    <Modal title={`${t.plan.byMonth}: ${sub?.name ?? cat.name} (${b.year})`} onClose={onClose} footer={<>
      <button type="button" class="btn" onClick={onClose}>{t.common.cancel}</button>
      <button type="submit" form="ov-form" class="btn primary">{t.common.save}</button>
    </>}>
      <p class="muted" style={{ marginTop: 0 }}>{t.plan.overridesHint(fmtMoney(base))}</p>
      <form id="ov-form" class="form" onSubmit={submit} noValidate>
        {MONTHS.map(m => (
          <label class="field" key={m}><span>{MONTH_NAMES[+m - 1]}</span>
            <input class="input num" inputMode="decimal" placeholder={toInput(base)} value={vals[m]} onInput={e => { const v = e.currentTarget.value; setVals(s => ({ ...s, [m]: v })); }} /></label>
        ))}
        {err && <p class="err full" role="alert">{err}</p>}
      </form>
    </Modal>
  );
}

function Totals({ year, cur, next }: { year: number; cur?: Budget; next?: Budget }) {
  const idx = catIndex.value;
  const table = (y: number, b?: Budget) => {
    const m = plannedTotals(b, null, idx), a = annual(b);
    const row = (label: string, k: keyof PlannedTotals, cls = '') => (
      <tr class={cls}><th scope="row">{label}</th><td class="num">{m ? fmtMoney(m[k]) : '—'}</td><td class="num">{a ? fmtMoney(a[k]) : '—'}</td></tr>
    );
    return (
      <table class="plan-totals" data-testid={`plan-totals-${y}`} key={y}>
        <caption>{t.plan.title(y)}</caption>
        <thead><tr><th /><th scope="col" class="num">{t.plan.perMonth}</th><th scope="col" class="num">{t.plan.perYear}</th></tr></thead>
        <tbody>{row(t.breakdown.income, 'income')}{row(t.breakdown.expense, 'expense')}{row(t.breakdown.investment, 'investment')}{row(t.plan.balance, 'balance', 'total')}</tbody>
      </table>
    );
  };
  return (
    <section class="card" aria-labelledby="plan-tot" data-testid="plan-totals">
      <div class="card-head"><h2 id="plan-tot">{t.plan.totals}</h2></div>
      <div class="grid2">{table(year, cur)}{table(year + 1, next)}</div>
    </section>
  );
}
