import { calendar, period } from '../state';
import { currentPeriod, MONTH_NAMES, periodTitle, nextPeriod, periodRange, previousPeriod } from '../../domain/periods';
import { fmtDateBr } from '../../domain/dates';
import { t } from '../../i18n/pt-BR';

/** Seletor de período: mês e ano, setas, "Mês atual" e o intervalo real (regra do dia 27 ou exceção). */
export function PeriodBar() {
  const key = period.value, cal = calendar.value;
  const { start, end } = periodRange(key, cal);
  const y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7));
  const set = (yy: number, mm: number) => { period.value = `${yy}-${String(mm).padStart(2, '0')}`; };
  const years: number[] = [];
  for (let i = y - 6; i <= y + 2; i++) years.push(i);
  const isCurrent = key === currentPeriod(cal);
  return (
    <div class="period card" role="group" aria-label={t.period.label}>
      <button type="button" class="btn icon" aria-label={t.period.prev} onClick={() => { period.value = previousPeriod(key, cal); }}>‹</button>
      <div class="label grow">
        <strong data-testid="period-label">{periodTitle(key)}</strong>
        <small data-testid="period-range">{t.period.range(fmtDateBr(start), fmtDateBr(end))}</small>
      </div>
      <button type="button" class="btn icon" aria-label={t.period.next} onClick={() => { period.value = nextPeriod(key, cal); }}>›</button>
      <select class="input" aria-label={t.period.month} value={m} onChange={e => set(y, Number(e.currentTarget.value))}>
        {MONTH_NAMES.map((n, i) => <option value={i + 1}>{n}</option>)}
      </select>
      <select class="input" aria-label={t.period.year} value={y} onChange={e => set(Number(e.currentTarget.value), m)}>
        {years.map(v => <option value={v}>{v}</option>)}
      </select>
      <button type="button" class="btn" disabled={isCurrent} onClick={() => { period.value = currentPeriod(cal); }}>{t.period.current}</button>
    </div>
  );
}
