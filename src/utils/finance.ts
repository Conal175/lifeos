import { addDays, differenceInCalendarDays } from 'date-fns';
import type { Budget, Debt, Transaction } from '../types';
import { calendarDate, getLocalDateString, parseLocalDate } from './date';

export function parsePositiveAmount(value: string | number): number | null {
  const amount = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) return null;
  return Math.round(amount * 100) / 100;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Dòng tiền thực tế đối với số dư: giao dịch liên kết khoản nợ được tính như thu/chi, tiết kiệm vẫn là nội bộ. */
export function transactionFlowType(transaction: Pick<Transaction, 'type' | 'transferDirection'>): Transaction['type'] {
  if (transaction.type === 'transfer' && transaction.transferDirection === 'debt_collection') return 'income';
  if (transaction.type === 'transfer' && transaction.transferDirection === 'debt_payment') return 'expense';
  return transaction.type;
}

export function summarizeTransactions(transactions: Pick<Transaction, 'type' | 'amount' | 'transferDirection'>[]) {
  const totals = transactions.reduce((result, transaction) => {
    const flow = transactionFlowType(transaction);
    if (flow === 'income') result.income += transaction.amount || 0;
    else if (flow === 'expense') result.expense += transaction.amount || 0;
    else result.transfer += transaction.amount || 0;
    return result;
  }, { income: 0, expense: 0, transfer: 0 });
  const income = roundMoney(totals.income);
  const expense = roundMoney(totals.expense);
  const transfer = roundMoney(totals.transfer);
  const net = roundMoney(income - expense);
  return { income, expense, transfer, net, savingsRate: income > 0 ? (net / income) * 100 : 0 };
}

function anchorDate(year: number, month: number, anchorDay: number): Date {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(anchorDay, lastDay));
}

/** Both endpoints are calendar dates; end is exclusive. Monthly anchors never drift. */
export function getBudgetCycle(startDate: string, period: Budget['period'], reference: string | Date = getLocalDateString()) {
  const base = parseLocalDate(startDate);
  const ref = typeof reference === 'string' ? parseLocalDate(reference) : reference;
  let start = base;
  let end: Date;
  if (period === 'week') {
    const days = differenceInCalendarDays(ref, base);
    const cycles = days >= 0 ? Math.floor(days / 7) : 0;
    start = addDays(base, cycles * 7);
    end = addDays(start, 7);
  } else {
    const anchor = base.getDate();
    let months = (ref.getFullYear() - base.getFullYear()) * 12 + ref.getMonth() - base.getMonth();
    if (months < 0) months = 0;
    let candidate = anchorDate(base.getFullYear(), base.getMonth() + months, anchor);
    if (candidate > ref && months > 0) {
      months--;
      candidate = anchorDate(base.getFullYear(), base.getMonth() + months, anchor);
    }
    start = candidate;
    end = anchorDate(base.getFullYear(), base.getMonth() + months + 1, anchor);
  }
  return { start: calendarDate(start), end: calendarDate(end) };
}

export function getBudgetSpent(budget: Pick<Budget, 'startDate' | 'period' | 'category' | 'name'>, transactions: Pick<Transaction, 'type' | 'category' | 'date' | 'amount'>[], reference: string | Date = getLocalDateString()) {
  const cycle = getBudgetCycle(budget.startDate, budget.period, reference);
  const spent = transactions.filter(t => t.type === 'expense' && t.category === (budget.category || budget.name) && calendarDate(t.date) >= cycle.start && calendarDate(t.date) < cycle.end)
    .reduce((sum, t) => sum + (t.amount || 0), 0);
  return { ...cycle, spent: roundMoney(spent) };
}

export function getDebtPaid(debt: Pick<Debt, 'amount' | 'completed' | 'paidAmount'>): number {
  const amount = Math.max(0, Number(debt.amount) || 0);
  if (debt.completed) return amount;
  return Math.min(amount, Math.max(0, roundMoney(Number(debt.paidAmount) || 0)));
}

export function getDebtRemaining(debt: Pick<Debt, 'amount' | 'completed' | 'paidAmount'>): number {
  return Math.max(0, roundMoney((Number(debt.amount) || 0) - getDebtPaid(debt)));
}

export function debtPaymentBalance(debt: Pick<Debt, 'amount' | 'completed' | 'paidAmount'>, payment: number): { paidAmount: number; completed: boolean } {
  const amount = Math.max(0, Number(debt.amount) || 0);
  const paidAmount = Math.min(amount, roundMoney(getDebtPaid(debt) + Math.max(0, Number(payment) || 0)));
  return { paidAmount, completed: paidAmount >= amount };
}

export function isLinkedTransaction(transaction: Pick<Transaction, 'savingsMovementId' | 'debtPaymentId'>): boolean {
  return Boolean(transaction.savingsMovementId || transaction.debtPaymentId);
}
