import { eachDayOfInterval, format, startOfMonth, startOfWeek, subMonths, subWeeks } from 'date-fns';
import type { Transaction } from '../types';
import { calendarDate, parseLocalDate, todayDate } from './date';
import { roundMoney, transactionFlowType } from './finance';

export const DASHBOARD_PERIODS = ['week', 'month', 'year'] as const;
export type DashboardPeriod = typeof DASHBOARD_PERIODS[number];
export const DASHBOARD_PERIOD_LABELS: Record<DashboardPeriod, string> = { week: 'Tuần', month: 'Tháng', year: 'Năm' };
export const DASHBOARD_TRANSACTION_DAYS = 366; // Includes a rolling year even when it crosses a leap day.

export function dashboardPeriod(value: string | null): DashboardPeriod {
  return value === 'week' || value === 'year' ? value : 'month';
}

export function dashboardFinanceRange(period: DashboardPeriod, now = todayDate()) {
  const start = period === 'week' ? subWeeks(now, 1) : period === 'month' ? subMonths(now, 1) : subMonths(now, 12);
  return { start, end: now };
}

export function dashboardTransactions<T extends Pick<Transaction, 'date'>>(transactions: T[], range: { start: Date; end: Date }): T[] {
  const start = calendarDate(range.start);
  const end = calendarDate(range.end);
  return transactions.filter(transaction => {
    if (!transaction.date) return false;
    const date = calendarDate(transaction.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || calendarDate(parseLocalDate(date)) !== date) return false;
    return date >= start && date <= end;
  });
}

export function dashboardCashFlow(transactions: Pick<Transaction, 'date' | 'type' | 'amount' | 'transferDirection'>[], period: DashboardPeriod, range: { start: Date; end: Date }) {
  const groups = new Map<string, { date: string; income: number; expense: number }>();
  const groupKey = (day: Date) => calendarDate(period === 'week' ? day : period === 'month' ? startOfWeek(day, { weekStartsOn: 1 }) : startOfMonth(day));
  for (const day of eachDayOfInterval(range)) {
    const key = groupKey(day);
    if (!groups.has(key)) groups.set(key, { date: format(day, period === 'year' ? 'MM/yy' : 'dd/MM'), income: 0, expense: 0 });
  }
  for (const transaction of dashboardTransactions(transactions, range)) {
    const flow = transactionFlowType(transaction);
    if (flow !== 'income' && flow !== 'expense') continue;
    const [year, month, day] = calendarDate(transaction.date).split('-').map(Number);
    const group = groups.get(groupKey(new Date(year, month - 1, day)));
    if (group) group[flow] += transaction.amount || 0;
  }
  return Array.from(groups.values()).map(group => ({ ...group, income: roundMoney(group.income), expense: roundMoney(group.expense) }));
}

export function dashboardExpenseCategories(transactions: Pick<Transaction, 'type' | 'amount' | 'category' | 'transferDirection'>[]) {
  const totals = transactions.filter(transaction => transactionFlowType(transaction) === 'expense').reduce<Record<string, number>>((categories, transaction) => {
    const category = transaction.category || 'Chưa phân loại';
    categories[category] = (categories[category] || 0) + (transaction.amount || 0);
    return categories;
  }, {});
  return Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, value]) => ({ name, value: roundMoney(value) }));
}
