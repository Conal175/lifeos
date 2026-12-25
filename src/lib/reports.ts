// Pure helpers for the Reports page: date ranges, flow-aware series and aggregations.
// All dates are ISO `YYYY-MM-DD` strings in Vietnam time (UTC+7), consistent with weekly.ts.
import type { Habit, Journal, Transaction } from '../types';
import { roundMoney, transactionFlowType } from '../utils/finance';
import { todayIso } from './weekly';

export type ReportsPeriod = 'month' | 'last_month' | '90d';
export const REPORTS_PERIODS: ReportsPeriod[] = ['month', 'last_month', '90d'];
export const REPORTS_PERIOD_LABELS: Record<ReportsPeriod, string> = { month: 'Tháng này', last_month: 'Tháng trước', '90d': '90 ngày qua' };

export interface DateRange { start: string; end: string }

// --- ISO date math (UTC anchored, so it is timezone-deterministic) ---
function isoToUtc(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}
function utcToIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
export function addDaysIso(iso: string, days: number): string {
  const date = isoToUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return utcToIso(date);
}
export function monthStartIso(iso: string, offsetMonths = 0): string {
  const [year, month] = iso.split('-').map(Number);
  const total = year * 12 + (month - 1) + offsetMonths;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
}
export function daysInMonthOf(iso: string): number {
  const firstOfNext = isoToUtc(monthStartIso(iso, 1));
  firstOfNext.setUTCDate(0);
  return firstOfNext.getUTCDate();
}
export function daysBetweenInclusive(start: string, end: string): number {
  return Math.round((isoToUtc(end).getTime() - isoToUtc(start).getTime()) / 86_400_000) + 1;
}
export function shortDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

export function reportsRange(period: ReportsPeriod, now: Date = new Date()): DateRange {
  const today = todayIso(now);
  if (period === '90d') return { start: addDaysIso(today, -89), end: today };
  const start = monthStartIso(today, period === 'last_month' ? -1 : 0);
  return { start, end: addDaysIso(start, daysInMonthOf(start) - 1) };
}

export function previousReportsRange(period: ReportsPeriod, range: DateRange): DateRange {
  if (period === '90d') return { start: addDaysIso(range.start, -90), end: addDaysIso(range.start, -1) };
  const start = monthStartIso(range.start, -1);
  return { start, end: addDaysIso(start, daysInMonthOf(start) - 1) };
}

export function inDateRange(date: string | null | undefined, range: DateRange): boolean {
  return !!date && /^\d{4}-\d{2}-\d{2}$/.test(date.slice(0, 10)) && date.slice(0, 10) >= range.start && date.slice(0, 10) <= range.end;
}

function flowTotals(transactions: Pick<Transaction, 'date' | 'type' | 'amount' | 'transferDirection'>[], range: DateRange) {
  let income = 0;
  let expense = 0;
  for (const transaction of transactions) {
    if (!inDateRange(transaction.date, range)) continue;
    const flow = transactionFlowType(transaction);
    if (flow === 'income') income += transaction.amount || 0;
    else if (flow === 'expense') expense += transaction.amount || 0;
  }
  return { income: roundMoney(income), expense: roundMoney(expense) };
}

export interface ReportsSummary {
  income: number;
  expense: number;
  net: number;
  savingsRate: number;
  prevExpense: number;
  expenseDeltaPct: number | null;
}

export function reportsSummary(transactions: Pick<Transaction, 'date' | 'type' | 'amount' | 'transferDirection'>[], range: DateRange, prevRange: DateRange): ReportsSummary {
  const { income, expense } = flowTotals(transactions, range);
  const { expense: prevExpense } = flowTotals(transactions, prevRange);
  return {
    income,
    expense,
    net: roundMoney(income - expense),
    savingsRate: income > 0 ? Math.round(((income - expense) / income) * 100) : 0,
    prevExpense,
    expenseDeltaPct: prevExpense > 0 ? Math.round(((expense - prevExpense) / prevExpense) * 100) : null,
  };
}

export interface FlowPoint { date: string; label: string; income: number; expense: number }

/** Daily bars for short ranges, Monday-based weekly bars once the period gets long. */
export function reportsFlowSeries(transactions: Pick<Transaction, 'date' | 'type' | 'amount' | 'transferDirection'>[], range: DateRange): FlowPoint[] {
  const weekly = daysBetweenInclusive(range.start, range.end) > 40;
  const buckets = new Map<string, FlowPoint>();
  if (weekly) {
    // Start from the Monday on or before range.start.
    const start = isoToUtc(range.start);
    const back = ((start.getUTCDay() + 6) % 7);
    let cursor = addDaysIso(range.start, -back);
    while (cursor <= range.end) {
      buckets.set(cursor, { date: cursor, label: shortDate(cursor), income: 0, expense: 0 });
      cursor = addDaysIso(cursor, 7);
    }
  } else {
    for (let cursor = range.start; cursor <= range.end; cursor = addDaysIso(cursor, 1)) {
      buckets.set(cursor, { date: cursor, label: shortDate(cursor), income: 0, expense: 0 });
    }
  }
  for (const transaction of transactions) {
    if (!inDateRange(transaction.date, range)) continue;
    const flow = transactionFlowType(transaction);
    if (flow !== 'income' && flow !== 'expense') continue;
    const day = transaction.date.slice(0, 10);
    const key = weekly ? addDaysIso(day, -((isoToUtc(day).getUTCDay() + 6) % 7)) : day;
    const bucket = buckets.get(key);
    if (bucket) bucket[flow] += transaction.amount || 0;
  }
  return Array.from(buckets.values()).map((bucket) => ({ ...bucket, income: roundMoney(bucket.income), expense: roundMoney(bucket.expense) }));
}

export interface CategorySlice { name: string; value: number; pct: number }

export function reportsExpenseByCategory(transactions: Pick<Transaction, 'date' | 'type' | 'amount' | 'category' | 'transferDirection'>[], range: DateRange, limit = 6): CategorySlice[] {
  const totals = new Map<string, number>();
  let total = 0;
  for (const transaction of transactions) {
    if (!inDateRange(transaction.date, range)) continue;
    if (transactionFlowType(transaction) !== 'expense') continue;
    const category = transaction.category || 'Chưa phân loại';
    totals.set(category, (totals.get(category) || 0) + (transaction.amount || 0));
    total += transaction.amount || 0;
  }
  return Array.from(totals.entries())
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([name, value]) => ({ name, value: roundMoney(value), pct: total > 0 ? Math.round((value / total) * 1000) / 10 : 0 }));
}

export function reportsMoodSeries(journal: Pick<Journal, 'date' | 'mood'>[], range: DateRange): Array<{ date: string; label: string; mood: number }> {
  return journal
    .filter((entry) => inDateRange(entry.date, range) && typeof entry.mood === 'number')
    .map((entry) => ({ date: entry.date.slice(0, 10), label: shortDate(entry.date.slice(0, 10)), mood: entry.mood as number }))
    .sort((left, right) => left.date.localeCompare(right.date));
}

export interface HabitCompletion { name: string; days: number; totalDays: number; pct: number }

export function reportsHabitCompletion(habits: Pick<Habit, 'name' | 'completedDates'>[], range: DateRange): HabitCompletion[] {
  const totalDays = daysBetweenInclusive(range.start, range.end);
  return habits
    .map((habit) => {
      const days = (habit.completedDates || []).filter((date) => inDateRange(date, range)).length;
      return { name: habit.name || 'Thói quen', days, totalDays, pct: totalDays > 0 ? Math.round((days / totalDays) * 100) : 0 };
    })
    .sort((left, right) => right.pct - left.pct);
}

export interface TopExpense { date: string; category: string; amount: number }

export function reportsTopExpenses(transactions: Pick<Transaction, 'date' | 'type' | 'amount' | 'category' | 'transferDirection'>[], range: DateRange, limit = 5): TopExpense[] {
  return transactions
    .filter((transaction) => inDateRange(transaction.date, range) && transactionFlowType(transaction) === 'expense')
    .sort((left, right) => (right.amount || 0) - (left.amount || 0))
    .slice(0, limit)
    .map((transaction) => ({ date: transaction.date.slice(0, 10), category: transaction.category || 'Chưa phân loại', amount: transaction.amount || 0 }));
}

/** Compact money for axis ticks: 1_200_000 → "1tr", 45_000 → "45k". */
export function moneyShort(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${Math.round(value / 100_000) / 10}tr`;
  if (Math.abs(value) >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}
