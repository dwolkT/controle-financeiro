// 6.1 Mês-base (períodos). O mês-base nunca é gravado: é sempre derivado da data e do calendário do dono.
import type { Calendar, DateStr, PeriodKey } from './types';
import { addDays, lastDayOfMonth, today } from './dates';

export const DEFAULT_CALENDAR: Calendar = { rule: { start_day: 27, start_in: 'previous_month' }, overrides: [] };

/** Aritmética de chave AAAA-MM (só para achar vizinhos candidatos; o "período anterior" oficial é 6.1.3). */
export function shiftKey(key: PeriodKey, n: number): PeriodKey {
  const [y, m] = key.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/** Dia de início da regra no mês (ano, mês), limitado ao último dia do mês (ex.: dia 31 em fevereiro). */
function ruleStartIn(y: number, m: number, day: number): DateStr {
  const d = Math.min(day, lastDayOfMonth(y, m));
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 6.1.1: início do período pela regra, sem exceções. */
function ruleStart(key: PeriodKey, cal: Calendar): DateStr {
  const { start_day, start_in } = cal.rule;
  const k = start_in === 'previous_month' ? shiftKey(key, -1) : key;
  const [y, m] = k.split('-').map(Number);
  return ruleStartIn(y, m, start_day);
}

const override = (key: PeriodKey, cal: Calendar) => cal.overrides?.find(o => o.key === key);

/** Datas reais do período. 6.1.2: uma exceção vale para a sua chave e ajusta o fim do anterior e o início do seguinte. */
export function periodRange(key: PeriodKey, cal: Calendar): { start: DateStr; end: DateStr } {
  const ov = override(key, cal);
  if (ov) return { start: ov.start, end: ov.end };
  const prevOv = override(shiftKey(key, -1), cal);
  const nextOv = override(shiftKey(key, 1), cal);
  const start = prevOv ? addDays(prevOv.end, 1) : ruleStart(key, cal);
  const end = nextOv ? addDays(nextOv.start, -1) : addDays(ruleStart(shiftKey(key, 1), cal), -1);
  return { start, end };
}

/** 6.1.1 e 6.1.2: período de uma data. */
export function periodOf(d: DateStr, cal: Calendar): PeriodKey {
  for (const o of cal.overrides ?? []) if (o.start <= d && d <= o.end) return o.key;
  // candidato pela regra; confere os vizinhos porque uma exceção pode ter deslocado as bordas
  const m = d.slice(0, 7);
  const [y, mo] = m.split('-').map(Number);
  const { start_day, start_in } = cal.rule;
  const startThisMonth = ruleStartIn(y, mo, start_day);
  const cand = start_in === 'previous_month' ? (d >= startThisMonth ? shiftKey(m, 1) : m) : (d >= startThisMonth ? m : shiftKey(m, -1));
  for (const k of [cand, shiftKey(cand, -1), shiftKey(cand, 1)]) {
    const r = periodRange(k, cal);
    if (r.start <= d && d <= r.end) return k;
  }
  return cand;
}

/** 6.1.3: período anterior = o período em que cai o dia anterior ao início (nunca "mês − 1"). */
export const previousPeriod = (key: PeriodKey, cal: Calendar): PeriodKey => periodOf(addDays(periodRange(key, cal).start, -1), cal);
export const nextPeriod = (key: PeriodKey, cal: Calendar): PeriodKey => periodOf(addDays(periodRange(key, cal).end, 1), cal);

/** 6.1.4: lançamento com period_override vai para esse período. */
export const txPeriod = (t: { posted_date: DateStr; period_override?: PeriodKey }, cal: Calendar): PeriodKey =>
  t.period_override ?? periodOf(t.posted_date, cal);

/** 6.1.5: o período corrente contém a data de hoje. */
export const currentPeriod = (cal: Calendar, d: DateStr = today()): PeriodKey => periodOf(d, cal);

/** Os n períodos que terminam em `key` (do mais antigo ao mais novo), seguindo o calendário. */
export function lastPeriods(key: PeriodKey, n: number, cal: Calendar): PeriodKey[] {
  const out = [key];
  while (out.length < n) out.unshift(previousPeriod(out[0], cal));
  return out;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const periodLabel = (key: PeriodKey) => `${MESES[Number(key.slice(5, 7)) - 1]} de ${key.slice(0, 4)}`;
export const periodShort = (key: PeriodKey) => `${MESES[Number(key.slice(5, 7)) - 1].slice(0, 3)}/${key.slice(2, 4)}`;
export const MONTH_NAMES = MESES;
/** "Dezembro de 2026" (só a primeira letra maiúscula). */
export const periodTitle = (key: PeriodKey) => { const l = periodLabel(key); return l[0].toUpperCase() + l.slice(1); };
