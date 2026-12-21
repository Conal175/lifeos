import { describe, expect, it } from 'vitest';
import { getBudgetCycle, getBudgetSpent, getDebtPaid, getDebtRemaining, parsePositiveAmount, summarizeTransactions } from './finance';

const budget = { name: 'Ăn uống', category: 'Ăn uống', startDate: '2025-01-31', period: 'month' as const };

describe('finance', () => {
  it('separates transfers from income and expense', () => {
    expect(summarizeTransactions([{ type: 'income', amount: 1000 }, { type: 'expense', amount: 250 }, { type: 'transfer', amount: 700 }])).toEqual({ income: 1000, expense: 250, transfer: 700, net: 750, savingsRate: 75 });
  });
  it('validates positive amounts and precision', () => {
    expect(parsePositiveAmount('0')).toBeNull();
    expect(parsePositiveAmount('-10')).toBeNull();
    expect(parsePositiveAmount('10.001')).toBeNull();
    expect(parsePositiveAmount('10.25')).toBe(10.25);
  });
  it('clamps month ends without drifting from the original anchor', () => {
    expect(getBudgetCycle(budget.startDate, 'month', '2025-02-28')).toEqual({ start: '2025-02-28', end: '2025-03-31' });
    expect(getBudgetCycle(budget.startDate, 'month', '2025-03-30')).toEqual({ start: '2025-02-28', end: '2025-03-31' });
    expect(getBudgetCycle(budget.startDate, 'month', '2025-03-31')).toEqual({ start: '2025-03-31', end: '2025-04-30' });
    expect(getBudgetCycle('2024-01-29', 'month', '2024-02-29')).toEqual({ start: '2024-02-29', end: '2024-03-29' });
    expect(getBudgetCycle('2025-01-30', 'month', '2025-02-28')).toEqual({ start: '2025-02-28', end: '2025-03-30' });
  });
  it('uses weekly boundaries and filters transfers and categories', () => {
    expect(getBudgetCycle('2025-01-01', 'week', '2025-01-08')).toEqual({ start: '2025-01-08', end: '2025-01-15' });
    const transactions = [
      { type: 'expense' as const, category: 'Ăn uống', date: '2025-02-27', amount: 10 },
      { type: 'expense' as const, category: 'Ăn uống', date: '2025-02-28', amount: 20 },
      { type: 'transfer' as const, category: 'Ăn uống', date: '2025-03-01', amount: 100 },
      { type: 'expense' as const, category: 'Khác', date: '2025-03-01', amount: 200 },
      { type: 'expense' as const, category: 'Ăn uống', date: '2025-03-31', amount: 300 },
    ];
    expect(getBudgetSpent(budget, transactions, '2025-03-01').spent).toBe(20);
  });
  it('calculates partial debt and legacy completed debt', () => {
    expect(getDebtPaid({ amount: 100, completed: true })).toBe(100);
    expect(getDebtPaid({ amount: 100, completed: false, paidAmount: 30 })).toBe(30);
    expect(getDebtRemaining({ amount: 100, completed: false, paidAmount: 30 })).toBe(70);
  });
});
