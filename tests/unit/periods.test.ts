import { describe, expect, it } from 'vitest';
import { DEFAULT_CALENDAR, currentPeriod, periodLabel, periodOf, periodRange, previousPeriod, nextPeriod, txPeriod } from '../../src/domain/periods';
import type { Calendar } from '../../src/domain/types';

const COM_EXCECAO: Calendar = {
  rule: { start_day: 27, start_in: 'previous_month' },
  overrides: [{ key: '2026-12', label: 'Dez/2026', start: '2026-11-27', end: '2026-12-29' }],
};

describe('6.1 mês-base', () => {
  it('caso de ouro 1: 26/06 e 27/06/2026 caem em períodos diferentes (6.1.1)', () => {
    expect(periodOf('2026-06-26', DEFAULT_CALENDAR)).toBe('2026-06');
    expect(periodOf('2026-06-27', DEFAULT_CALENDAR)).toBe('2026-07');
  });

  it('período 2026-07 vai de 27/06 a 26/07 (6.1.1)', () => {
    expect(periodRange('2026-07', DEFAULT_CALENDAR)).toEqual({ start: '2026-06-27', end: '2026-07-26' });
    expect(periodRange('2026-03', DEFAULT_CALENDAR)).toEqual({ start: '2026-02-27', end: '2026-03-26' });
    expect(periodRange('2026-01', DEFAULT_CALENDAR)).toEqual({ start: '2025-12-27', end: '2026-01-26' });
  });

  it('exceção prevalece sobre a regra e empurra os vizinhos (6.1.2)', () => {
    expect(periodOf('2026-12-28', COM_EXCECAO)).toBe('2026-12');
    expect(periodOf('2026-12-29', COM_EXCECAO)).toBe('2026-12');
    expect(periodOf('2026-12-30', COM_EXCECAO)).toBe('2027-01');
    expect(periodRange('2027-01', COM_EXCECAO)).toEqual({ start: '2026-12-30', end: '2027-01-26' });
    expect(periodRange('2026-11', COM_EXCECAO)).toEqual({ start: '2026-10-27', end: '2026-11-26' });
  });

  it('caso de ouro 2: o período anterior de 2027-01 é 2026-12, com as datas da exceção (6.1.3)', () => {
    const prev = previousPeriod('2027-01', COM_EXCECAO);
    expect(prev).toBe('2026-12');
    expect(periodRange(prev, COM_EXCECAO)).toEqual({ start: '2026-11-27', end: '2026-12-29' });
    expect(previousPeriod('2026-01', DEFAULT_CALENDAR)).toBe('2025-12');
    expect(nextPeriod('2026-12', COM_EXCECAO)).toBe('2027-01');
  });

  it('período anterior respeita exceção que encurta o mês', () => {
    const cal: Calendar = { rule: { start_day: 27, start_in: 'previous_month' }, overrides: [{ key: '2026-05', start: '2026-04-27', end: '2026-05-20' }] };
    expect(periodOf('2026-05-21', cal)).toBe('2026-06');
    expect(previousPeriod('2026-06', cal)).toBe('2026-05');
  });

  it('period_override manda no lançamento (6.1.4)', () => {
    expect(txPeriod({ posted_date: '2026-06-10', period_override: '2026-08' }, DEFAULT_CALENDAR)).toBe('2026-08');
    expect(txPeriod({ posted_date: '2026-06-10' }, DEFAULT_CALENDAR)).toBe('2026-06');
  });

  it('período corrente contém a data de hoje (6.1.5)', () => {
    expect(currentPeriod(DEFAULT_CALENDAR, '2026-12-06')).toBe('2026-12');
    expect(currentPeriod(DEFAULT_CALENDAR, '2026-12-27')).toBe('2027-01');
  });

  it('mês civil e dia de início que não existe no mês', () => {
    const civil: Calendar = { rule: { start_day: 1, start_in: 'same_month' } };
    expect(periodRange('2028-02', civil)).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    const d31: Calendar = { rule: { start_day: 31, start_in: 'previous_month' } };
    expect(periodRange('2026-03', d31)).toEqual({ start: '2026-02-28', end: '2026-03-30' });
    expect(periodOf('2026-02-28', d31)).toBe('2026-03');
  });

  it('rótulo', () => { expect(periodLabel('2026-07')).toBe('julho de 2026'); });
});
