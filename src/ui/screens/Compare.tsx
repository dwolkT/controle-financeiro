import { useMemo, useState } from 'preact/hooks';
import { compare, type CompareBlock, type CompareLine } from '../../domain/compare';
import { budgeted } from '../../domain/budget';
import { fmtDateBr } from '../../domain/dates';
import { fmtMoney } from '../../domain/money';
import { periodTitle } from '../../domain/periods';
import { calendar, catIndex, categories, period, periodBudget, transactions } from '../state';
import { PeriodBar } from '../components/PeriodBar';
import { t } from '../../i18n/pt-BR';

const TONE = { income: 'inc', expense: 'exp', investment: 'inv' } as const;
const signed = (v: number) => `${v > 0 ? '+' : ''}${fmtMoney(v)}`;
/** Variação boa ou ruim: receita subir é bom; despesa e investimento são neutros na cor, despesa subir é alerta. */
const varClass = (kind: CompareBlock['kind'] | 'balance', v: number) =>
  !v ? 'muted' : kind === 'income' || kind === 'balance' ? (v > 0 ? 'inc' : 'exp') : kind === 'expense' ? (v > 0 ? 'exp' : 'inc') : '';

/** 6.5.1: período de referência contra o anterior segundo o calendário, com planejado do ano de referência. */
export function Compare() {
  const key = period.value, cal = calendar.value, idx = catIndex.value, bud = periodBudget.value;
  const c = useMemo(() => compare(transactions.value, categories.value, idx, cal, key, budgeted(bud, key)), [transactions.value, categories.value, idx, cal, key, bud]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const prevH = `${periodTitle(c.prevKey)}`, curH = `${periodTitle(c.key)}`;

  const line = (kind: CompareBlock['kind'], l: CompareLine, sub = false) => (
    <tr key={l.id} class={sub ? 'sub' : ''} data-testid={sub ? undefined : `cmp-${l.id}`}>
      <th scope="row">
        <span class="name">
          {!sub && (l.subs.length
            ? <button type="button" class="toggle" aria-expanded={open.has(l.id)} aria-label={`${open.has(l.id) ? t.breakdown.collapse : t.breakdown.expand}: ${l.name}`} onClick={() => toggle(l.id)}>{open.has(l.id) ? '▾' : '▸'}</button>
            : <span class="toggle" />)}
          {!sub && <span class="dot" style={{ background: l.color }} />}<span>{l.name}</span>
        </span>
      </th>
      <td class="num" data-label={prevH}>{fmtMoney(l.prev)}</td>
      <td class="num" data-label={curH}>{fmtMoney(l.cur)}</td>
      <td class="num muted" data-label={t.cmp.planned}>{l.planned == null ? '—' : fmtMoney(l.planned)}</td>
      <td class={`num ${varClass(kind, l.variation)}`} data-label={t.cmp.variation}>{signed(l.variation)}</td>
    </tr>
  );

  return (
    <div class="stack">
      <PeriodBar />
      <section class="card" aria-labelledby="cmp-h">
        <div class="card-head">
          <h2 id="cmp-h">{t.cmp.title}</h2>
          <p class="muted" style={{ margin: 0 }} data-testid="cmp-range">
            {t.cmp.range(curH, fmtDateBr(c.range.start), fmtDateBr(c.range.end), prevH, fmtDateBr(c.prevRange.start), fmtDateBr(c.prevRange.end))}
          </p>
        </div>
        {!bud && <p class="hint" style={{ marginTop: 0 }}>{t.cmp.noBudget(Number(key.slice(0, 4)))}</p>}
        <div class="table-wrap">
          <table class="cmp" data-testid="cmp-table">
            <thead><tr><th scope="col">{t.plan.category}</th><th scope="col" class="num">{prevH}</th><th scope="col" class="num">{curH}</th>
              <th scope="col" class="num">{t.cmp.planned}</th><th scope="col" class="num">{t.cmp.variation}</th></tr></thead>
            {c.blocks.map(b => (
              <tbody key={b.kind} data-testid={`cmp-${b.kind}`}>
                <tr class="block">
                  <th scope="row"><span class={TONE[b.kind]}>{b.kind === 'investment' ? t.cmp.investNet : t.breakdown[b.kind]}</span></th>
                  <td class="num" data-label={prevH}>{fmtMoney(b.prev)}</td><td class="num" data-label={curH}>{fmtMoney(b.cur)}</td>
                  <td class="num muted" data-label={t.cmp.planned}>{b.planned == null ? '—' : fmtMoney(b.planned)}</td>
                  <td class={`num ${varClass(b.kind, b.variation)}`} data-label={t.cmp.variation}>{signed(b.variation)}</td>
                </tr>
                {b.lines.map(l => [line(b.kind, l), ...(open.has(l.id) ? l.subs.map(s => line(b.kind, s, true)) : [])])}
                {!b.lines.length && <tr><td colSpan={5} class="muted">{t.cmp.emptyBlock}</td></tr>}
              </tbody>
            ))}
            <tbody>
              <tr class="block total" data-testid="cmp-balance">
                <th scope="row">{t.kpi.balance}</th>
                <td class="num" data-label={prevH}>{fmtMoney(c.balance.prev)}</td><td class="num" data-label={curH}>{fmtMoney(c.balance.cur)}</td>
                <td class="num muted" data-label={t.cmp.planned}>{c.balance.planned == null ? '—' : fmtMoney(c.balance.planned)}</td>
                <td class={`num ${varClass('balance', c.balance.variation)}`} data-label={t.cmp.variation}>{signed(c.balance.variation)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
