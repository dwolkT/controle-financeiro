// Datas são strings AAAA-MM-DD sem fuso. Aritmética em UTC para não sofrer com horário de verão.
import type { DateStr } from './types';

const toUtc = (d: DateStr) => { const [y, m, day] = d.split('-').map(Number); return Date.UTC(y, m - 1, day); };
const fromUtc = (t: number): DateStr => new Date(t).toISOString().slice(0, 10);

export const addDays = (d: DateStr, n: number): DateStr => fromUtc(toUtc(d) + n * 86_400_000);
export const daysBetween = (a: DateStr, b: DateStr) => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
export const today = (): DateStr => new Date().toLocaleDateString('sv-SE');
export const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const fmtDateBr = (d: DateStr) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const fmtDayMonth = (d: DateStr) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Mesmo dia n meses depois; sem esse dia no mês (31/01 + 1), o último dia do mês. */
export function addMonths(d: DateStr, n: number): DateStr {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = lastDayOfMonth(t.getUTCFullYear(), t.getUTCMonth() + 1);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
