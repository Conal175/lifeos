import { describe, expect, it } from 'vitest';
import { debtPaymentBalance, getBudgetCycle, getBudgetSpent, getDebtPaid, getDebtRemaining, parsePositiveAmount, summarizeTransactions, transactionFlowType } from './finance';

const budget = { name: 'Ăn uống', category: 'Ăn uống', startDate: '2025-01-31', period: 'month' as const };

describe('finance', () => {
  it('separates transfers from income and expense', () => {
    expect(summarizeTransactions([{ type: 'income', amount: 1000 }, { type: 'expense', amount: 250 }, { type: 'transfer', amount: 700 }])).toEqual({ income: 1000, expense: 250, transfer: 700, net: 750, savingsRate: 75 });
  });
  it('counts linked debt flows as income and expense while other transfers stay internal', () => {
    expect(transactionFlowType({ type: 'transfer', transferDirection: 'debt_collection' })).toBe('income');
    expect(transactionFlowType({ type: 'transfer', transferDirection: 'debt_payment' })).toBe('expense');
    expect(transactionFlowType({ type: 'transfer', transferDirection: 'deposit' })).toBe('transfer');
    expect(transactionFlowType({ type: 'expense', transferDirection: null })).toBe('expense');
    const totals = summarizeTransactions([
      { type: 'income', amount: 1000 },
      { type: 'expense', amount: 250 },
      { type: 'transfer', amount: 500, transferDirection: 'debt_collection' },
      { type: 'transfer', amount: 300, transferDirection: 'debt_payment' },
      { type: 'transfer', amount: 700, transferDirection: 'deposit' },
      { type: 'transfer', amount: 50 },
    ]);
    expect(totals).toMatchObject({ income: 1500, expense: 550, transfer: 750, net: 950 });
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
  it('treats missing paid amounts as zero and derives the balance after each payment', () => {
    expect(getDebtPaid({ amount: 100, completed: false, paidAmount: null as unknown as number })).toBe(0);
    expect(getDebtRemaining({ amount: 100, completed: false, paidAmount: null as unknown as number })).toBe(100);
    expect(getDebtPaid({ amount: 100, completed: true, paidAmount: null as unknown as number })).toBe(100);
    expect(getDebtPaid({ amount: 100, completed: false, paidAmount: '30' as unknown as number })).toBe(30);
    expect(debtPaymentBalance({ amount: 500, completed: false, paidAmount: 100 }, 150)).toEqual({ paidAmount: 250, completed: false });
    expect(debtPaymentBalance({ amount: 500, completed: false, paidAmount: 400 }, 100)).toEqual({ paidAmount: 500, completed: true });
    expect(debtPaymentBalance({ amount: 500, completed: false, paidAmount: 400 }, 999)).toEqual({ paidAmount: 500, completed: true });
    expect(debtPaymentBalance({ amount: 500, completed: false, paidAmount: null as unknown as number }, 500)).toEqual({ paidAmount: 500, completed: true });
    const settled = debtPaymentBalance({ amount: 500, completed: false, paidAmount: 400 }, 100);
    expect(getDebtRemaining({ amount: 500, ...settled })).toBe(0);
    expect(getDebtPaid({ amount: 500, ...settled })).toBe(500);
  });
});
