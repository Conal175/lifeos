import { describe, expect, it } from 'vitest';
import {
  REPORTS_PERIOD_LABELS, addDaysIso, daysInMonthOf, daysBetweenInclusive, moneyShort, previousReportsRange,
  reportsExpenseByCategory, reportsFlowSeries, reportsHabitCompletion, reportsMoodSeries, reportsRange, reportsSummary,
  reportsTopExpenses, type DateRange,
} from './reports';
import type { Habit, Journal, Transaction } from '../types';

const NOW = new Date('2026-12-23T04:00:00Z'); // Vietnam date 2026-12-23
const DECEMBER: DateRange = { start: '2026-12-01', end: '2026-12-31' };

function tx(partial: Partial<Transaction>): Transaction {
  return { id: 'x', userId: 'u', type: 'expense', amount: 0, category: 'Khác', description: '', tags: [], date: '2026-12-05', ...partial };
}

describe('reports date math', () => {
  it('crosses days and months safely on ISO strings', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2027-01-01', -1)).toBe('2026-12-31');
    expect(daysInMonthOf('2026-02-01')).toBe(28);
    expect(daysInMonthOf('2024-02-01')).toBe(29); // leap year
    expect(daysInMonthOf('2026-12-23')).toBe(31);
    expect(daysBetweenInclusive('2026-12-01', '2026-12-31')).toBe(31);
  });

  it('builds calendar-month and rolling ranges from the Vietnam date', () => {
    expect(reportsRange('month', NOW)).toEqual(DECEMBER);
    expect(reportsRange('last_month', NOW)).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(reportsRange('90d', NOW)).toEqual({ start: '2026-09-25', end: '2026-12-23' });
    expect(REPORTS_PERIOD_LABELS.month).toBe('Tháng này');
  });

  it('shifts the comparison range to the equivalent previous period', () => {
    expect(previousReportsRange('month', DECEMBER)).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(previousReportsRange('last_month', reportsRange('last_month', NOW))).toEqual({ start: '2026-10-01', end: '2026-10-31' });
    const ninety = reportsRange('90d', NOW);
    const previous = previousReportsRange('90d', ninety);
    expect(previous.end).toBe('2026-09-24');
    expect(daysBetweenInclusive(previous.start, previous.end)).toBe(90);
  });
});

describe('reportsSummary with the global flow semantics', () => {
  it('counts debt collection as income and debt payment as expense', () => {
    const transactions = [
      tx({ id: 'i', type: 'income', amount: 10_000_000, date: '2026-12-01' }),
      tx({ id: 'c', type: 'transfer', amount: 500_000, transferDirection: 'debt_collection', date: '2026-12-02' }),
      tx({ id: 'e', type: 'expense', amount: 3_000_000, date: '2026-12-03' }),
      tx({ id: 'p', type: 'transfer', amount: 300_000, transferDirection: 'debt_payment', date: '2026-12-04' }),
      tx({ id: 's', type: 'transfer', amount: 1_000_000, transferDirection: 'deposit', date: '2026-12-05' }), // savings stays out
    ];
    const summary = reportsSummary(transactions, DECEMBER, { start: '2026-11-01', end: '2026-11-30' });
    expect(summary.income).toBe(10_500_000);
    expect(summary.expense).toBe(3_300_000);
    expect(summary.net).toBe(7_200_000);
    expect(summary.savingsRate).toBe(69); // (10.5-3.3)/10.5 = 68.6 → 69
    expect(summary.expenseDeltaPct).toBeNull(); // no previous expense
  });

  it('compares against the previous period expenses', () => {
    const transactions = [
      tx({ id: 'e', type: 'expense', amount: 3_300_000, date: '2026-12-10' }),
      tx({ id: 'p', type: 'expense', amount: 4_000_000, date: '2026-11-10' }),
    ];
    expect(reportsSummary(transactions, DECEMBER, { start: '2026-11-01', end: '2026-11-30' }).expenseDeltaPct).toBe(-17);
  });
});

describe('reportsFlowSeries', () => {
  it('buckets short ranges per day', () => {
    const series = reportsFlowSeries([
      tx({ id: 'a', type: 'income', amount: 100, date: '2026-12-02' }),
      tx({ id: 'b', type: 'expense', amount: 40, date: '2026-12-02' }),
      tx({ id: 'c', type: 'expense', amount: 60, date: '2026-12-31' }),
    ], DECEMBER);
    expect(series).toHaveLength(31);
    expect(series[0]).toEqual({ date: '2026-12-01', label: '01/12', income: 0, expense: 0 });
    expect(series[1]).toEqual({ date: '2026-12-02', label: '02/12', income: 100, expense: 40 });
    expect(series[30].expense).toBe(60);
  });

  it('switches to Monday-based weekly buckets for long ranges', () => {
    const ninety = reportsRange('90d', NOW);
    const series = reportsFlowSeries([tx({ id: 'a', type: 'expense', amount: 90, date: '2026-09-25' })], ninety); // Friday → week of Mon 21/09
    expect(series[0].date).toBe('2026-09-21');
    expect(series[0].expense).toBe(90);
    expect(series.at(-1)!.date).toBe('2026-12-21');
    for (let index = 1; index < series.length; index += 1) expect(series[index].date).toBe(addDaysIso(series[index - 1].date, 7));
  });
});

describe('aggregations', () => {
  it('breaks expenses down by category with percentages', () => {
    const slices = reportsExpenseByCategory([
      tx({ id: 'a', amount: 2_000_000, category: 'Ăn uống' }),
      tx({ id: 'b', amount: 1_000_000, category: 'Di chuyển' }),
      tx({ id: 'c', amount: 500_000, category: '' }), // unclassified fallback
      tx({ id: 'd', type: 'income', amount: 9_999, category: 'Không tính' }),
    ], DECEMBER);
    expect(slices[0]).toEqual({ name: 'Ăn uống', value: 2_000_000, pct: 57.1 });
    expect(slices[2].name).toBe('Chưa phân loại');
    expect(slices.some((slice) => slice.name === 'Không tính')).toBe(false);
  });

  it('keeps dated, mood-scored journal entries in order', () => {
    const series = reportsMoodSeries([
      { id: 'b', userId: 'u', date: '2026-12-20', content: '', mood: 3, attachments: [], locked: false },
      { id: 'a', userId: 'u', date: '2026-12-02', content: '', mood: 5, attachments: [], locked: false },
      { id: 'x', userId: 'u', date: '2026-11-30', content: '', mood: 2, attachments: [], locked: false }, // outside
      { id: 'n', userId: 'u', date: '2026-12-10', content: '', mood: null, attachments: [], locked: false }, // no mood
    ] as Journal[], DECEMBER);
    expect(series).toEqual([
      { date: '2026-12-02', label: '02/12', mood: 5 },
      { date: '2026-12-20', label: '20/12', mood: 3 },
    ]);
  });

  it('measures habit completion over the whole range', () => {
    const completions = reportsHabitCompletion([
      { name: 'Đọc', completedDates: ['2026-12-01', '2026-12-02', '2026-12-31'] },
      { name: 'Chạy', completedDates: ['2026-11-30'] }, // outside only
    ] as Pick<Habit, 'name' | 'completedDates'>[], DECEMBER);
    expect(completions[0]).toEqual({ name: 'Đọc', days: 3, totalDays: 31, pct: 10 });
    expect(completions[1]).toEqual({ name: 'Chạy', days: 0, totalDays: 31, pct: 0 });
  });

  it('ranks the largest expenses', () => {
    const top = reportsTopExpenses([
      tx({ id: 'a', amount: 100, category: 'Nhỏ' }),
      tx({ id: 'b', amount: 900, category: 'Lớn' }),
      tx({ id: 'c', amount: 500, category: 'Vừa' }),
      tx({ id: 'd', type: 'income', amount: 9_999, category: 'Không tính' }),
    ], DECEMBER, 2);
    expect(top.map((item) => item.category)).toEqual(['Lớn', 'Vừa']);
  });

  it('shortens money for axis ticks', () => {
    expect(moneyShort(1_200_000)).toBe('1.2tr');
    expect(moneyShort(45_000)).toBe('45k');
    expect(moneyShort(300)).toBe('300');
  });
});
