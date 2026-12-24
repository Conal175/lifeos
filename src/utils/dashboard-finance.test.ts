import { describe, expect, it } from 'vitest';
import { calendarDate, parseLocalDate } from './date';
import { dashboardCashFlow, dashboardExpenseCategories, dashboardFinanceRange, dashboardPeriod, dashboardTransactions } from './dashboard-finance';

const range = (period: 'week' | 'month' | 'year', end = '2026-12-21') => dashboardFinanceRange(period, parseLocalDate(end));
const tx = (date: string, type: 'income' | 'expense' | 'transfer', amount: number, category = 'Ăn uống', transferDirection?: 'deposit' | 'withdraw' | 'debt_payment' | 'debt_collection') => ({ date, type, amount, category, ...(transferDirection ? { transferDirection } : {}) });

describe('dashboard finance ranges and charts', () => {
  it('uses the Reports rolling periods, including month end and leap-year boundaries', () => {
    expect(dashboardPeriod(null)).toBe('month'); expect(dashboardPeriod('invalid')).toBe('month'); expect(dashboardPeriod('week')).toBe('week'); expect(dashboardPeriod('year')).toBe('year');
    expect(calendarDate(range('week').start)).toBe('2026-12-14');
    expect(calendarDate(range('month').start)).toBe('2026-11-21');
    expect(calendarDate(range('year').start)).toBe('2025-12-21');
    expect(calendarDate(range('month', '2024-03-31').start)).toBe('2024-02-29');
    expect(calendarDate(range('year', '2024-03-01').start)).toBe('2023-03-01');
  });

  it('includes both calendar endpoints and excludes future, older and invalid dates', () => {
    const transactions = [tx('2026-11-21', 'income', 1), tx('2026-12-21T23:59:59', 'income', 2), tx('2026-11-20', 'income', 3), tx('2026-12-22', 'income', 4), tx('2026-11-31', 'income', 5), tx('', 'income', 6)];
    expect(dashboardTransactions(transactions, range('month'))).toEqual(transactions.slice(0, 2));
  });

  it('groups daily, weekly and monthly cash flow without counting transfers', () => {
    const transactions = [tx('2026-12-14', 'income', 10), tx('2026-12-15', 'expense', 3), tx('2026-12-21', 'income', 20), tx('2026-12-21', 'transfer', 99), tx('2026-11-21', 'expense', 5), tx('2025-12-21', 'income', 7), tx('2026-12-22', 'income', 100)];
    const daily = dashboardCashFlow(transactions, 'week', range('week'));
    expect(daily).toHaveLength(8); expect(daily[0]).toEqual({ date: '14/12', income: 10, expense: 0 }); expect(daily.at(-1)).toEqual({ date: '21/12', income: 20, expense: 0 });
    const weekly = dashboardCashFlow(transactions, 'month', range('month'));
    expect(weekly).toHaveLength(6); expect(weekly[0]).toEqual({ date: '21/11', income: 0, expense: 5 }); expect(weekly[4]).toEqual({ date: '14/12', income: 10, expense: 3 }); expect(weekly.at(-1)).toEqual({ date: '21/12', income: 20, expense: 0 });
    const yearly = dashboardCashFlow(transactions, 'year', range('year'));
    expect(yearly).toHaveLength(13); expect(yearly[0]).toEqual({ date: '12/25', income: 7, expense: 0 }); expect(yearly[11]).toEqual({ date: '11/26', income: 0, expense: 5 }); expect(yearly.at(-1)).toEqual({ date: '12/26', income: 30, expense: 3 });
    expect(yearly.reduce((sum, point) => sum + point.income, 0)).toBe(37);
  });

  it('counts debt collections and repayments in cash flow but keeps other transfers out', () => {
    const transactions = [
      tx('2026-12-21', 'income', 10),
      tx('2026-12-21', 'transfer', 40, 'Nợ', 'debt_collection'),
      tx('2026-12-21', 'transfer', 15, 'Nợ', 'debt_payment'),
      tx('2026-12-21', 'transfer', 99, 'Tiết kiệm', 'deposit'),
    ];
    const daily = dashboardCashFlow(transactions, 'week', range('week'));
    expect(daily.at(-1)).toEqual({ date: '21/12', income: 50, expense: 15 });
  });

  it('includes debt repayments in expense categories but not other transfers', () => {
    const transactions = [
      tx('2026-12-21', 'expense', 5, 'Ăn uống'),
      tx('2026-12-21', 'transfer', 30, 'Nợ', 'debt_payment'),
      tx('2026-12-21', 'transfer', 50, 'Nợ', 'debt_collection'),
      tx('2026-12-21', 'transfer', 99, 'Tiết kiệm', 'deposit'),
    ];
    expect(dashboardExpenseCategories(transactions)).toEqual([{ name: 'Nợ', value: 30 }, { name: 'Ăn uống', value: 5 }]);
  });

  it('shows only expenses in descending order and keeps the top six categories', () => {
    const transactions = [tx('2026-12-21', 'income', 1000, 'Lương'), tx('2026-12-21', 'transfer', 1000, 'Chuyển khoản'), tx('2026-12-21', 'expense', 1, 'A'), tx('2026-12-21', 'expense', 3, 'B'), tx('2026-12-21', 'expense', 2, 'A'), tx('2026-12-21', 'expense', 7, 'C'), tx('2026-12-21', 'expense', 6, 'D'), tx('2026-12-21', 'expense', 5, 'E'), tx('2026-12-21', 'expense', 4, 'F'), tx('2026-12-21', 'expense', 2, 'G')];
    expect(dashboardExpenseCategories(transactions)).toEqual([{ name: 'C', value: 7 }, { name: 'D', value: 6 }, { name: 'E', value: 5 }, { name: 'F', value: 4 }, { name: 'A', value: 3 }, { name: 'B', value: 3 }]);
  });
});
