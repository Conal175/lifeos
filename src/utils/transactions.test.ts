import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../types';
import { clearedTransactionFilters, continueTransactionForm, defaultTransactionFilters, emptyTransactionForm, filterTransactions, formatTransactionAmountInput, normalizeTransactionTime, parseTransactionAmount, readTransactionDraft, readTransactionFilters, recentTransactionCategories, transactionCategories, transactionDateRange, transactionFormData, transactionFormDirty, transactionFormFrom, transactionGroupLabel, transactionScope, transactionSource, transactionValidation, writeTransactionDraft, writeTransactionFilters } from './transactions';

const row = (id: string, data: Partial<Transaction> = {}): Transaction => ({ id, userId: 'u', type: 'expense', amount: 100, category: 'Ăn uống', description: '', tags: [], date: '2026-12-21', ...data });
const today = new Date(2026, 11, 21, 12);

afterEach(() => { vi.useRealTimers(); sessionStorage.clear(); });

describe('manual transaction entry', () => {
  it('uses the exact Vietnam button-press time and keeps it editable', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-20T17:05:09Z'));
    const form = emptyTransactionForm(['Ăn uống'], []);
    expect(form).toMatchObject({ type: 'expense', category: 'Ăn uống', date: '2026-12-21', time: '00:05:09' });
    vi.setSystemTime(new Date('2026-12-21T12:30:45Z'));
    expect(form.time).toBe('00:05:09');
    expect(transactionFormData({ ...form, amount: '50.000', date: '2026-12-19', time: '18:42:17' }, 'Khác')).toMatchObject({ amount: 50000, date: '2026-12-19', time: '18:42:17' });
  });

  it('accepts Vietnamese thousands and unambiguous decimals without guessing invalid grouping', () => {
    expect(parseTransactionAmount('50000')).toBe(50000); expect(parseTransactionAmount('50.000')).toBe(50000); expect(parseTransactionAmount('1.234.567')).toBe(1234567);
    expect(parseTransactionAmount('50.000,50')).toBe(50000.5); expect(parseTransactionAmount('10,25')).toBe(10.25); expect(parseTransactionAmount('10.25')).toBe(10.25); expect(parseTransactionAmount('50 000')).toBe(50000);
    expect(parseTransactionAmount('1,234')).toBeNull(); expect(parseTransactionAmount('1.23.456')).toBeNull(); expect(parseTransactionAmount('50.0000')).toBeNull(); expect(parseTransactionAmount('0')).toBeNull(); expect(parseTransactionAmount('-10')).toBeNull(); expect(parseTransactionAmount('1e3')).toBeNull();
    expect(formatTransactionAmountInput('50000')).toBe('50.000'); expect(formatTransactionAmountInput('50.000,50')).toBe('50.000,50'); expect(formatTransactionAmountInput('invalid')).toBe('invalid');
  });

  it('validates date/time and preserves legacy rows without inventing a time', () => {
    const form = emptyTransactionForm(['Ăn uống'], []);
    expect(transactionValidation({ ...form, amount: '1', date: '2026-02-30' })).toContain('ngày');
    expect(transactionValidation({ ...form, amount: '1', time: '24:00' })).toContain('giờ');
    expect(transactionValidation({ ...form, amount: '1', time: '' })).toContain('giờ');
    expect(normalizeTransactionTime('09:30')).toBe('09:30:00'); expect(normalizeTransactionTime('23:59:59')).toBe('23:59:59'); expect(normalizeTransactionTime('12:60')).toBeNull();
    const legacy = transactionFormFrom(row('legacy'));
    expect(legacy.time).toBe(''); expect(transactionValidation({ ...legacy, amount: '1' }, true)).toBe(''); expect(transactionFormData(legacy, 'Khác').time).toBeNull();
  });

  it('keeps exact category strings and selects the most recent matching type', () => {
    const budgets = [{ name: 'Ngân sách', category: 'Ăn uống' }, { name: 'Di chuyển', category: '' }];
    const transactions = [row('old', { date: '2026-12-19', category: 'Khác' }), row('new', { date: '2026-12-21', category: 'Cà phê' }), row('income', { type: 'income', category: 'Lương' })];
    expect(transactionCategories(budgets, transactions)).toEqual(['Ăn uống', 'Di chuyển', 'Khác', 'Cà phê', 'Lương', 'Lãi ngân hàng']);
    expect(recentTransactionCategories(transactions, 'expense')).toEqual(['Cà phê', 'Khác']); expect(recentTransactionCategories(transactions, 'income')).toEqual(['Lương']);
    expect(emptyTransactionForm(transactionCategories(budgets, transactions), recentTransactionCategories(transactions, 'expense')).category).toBe('Cà phê');
  });

  it('keeps type, category and datetime for save-and-add but clears entry details', () => {
    const form = { ...emptyTransactionForm(['Ăn uống'], []), amount: '50.000', description: 'Cà phê', tags: 'sáng', time: '08:09:10' };
    expect(continueTransactionForm(form)).toEqual({ ...form, amount: '', description: '', tags: '' });
    expect(transactionFormDirty(form, { ...form })).toBe(false); expect(transactionFormDirty({ ...form, time: '08:10:00' }, form)).toBe(true);
  });
});

describe('transaction filters and sources', () => {
  it('defaults to the current month, supports all-time and one-sided custom ranges', () => {
    const filters = defaultTransactionFilters();
    expect(filters.date).toBe('month'); expect(transactionScope(filters, today)).toBe('Tháng 12/2026');
    expect(transactionDateRange('month', '', '', today)).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    const rows = [row('old', { date: '2020-01-01' }), row('new', { date: '2026-12-20' })];
    expect(filterTransactions(rows, filters, today).map(item => item.id)).toEqual(['new']); expect(filterTransactions(rows, clearedTransactionFilters(), today).map(item => item.id)).toEqual(['new', 'old']);
    expect(filterTransactions(rows, { ...filters, date: 'custom', to: '2020-01-01' }, today).map(item => item.id)).toEqual(['old']);
    expect(filterTransactions(rows, { ...filters, date: 'custom', from: '2021-01-01', to: '2020-01-01' }, today)).toEqual([]);
  });

  it('searches accents, tags and Vietnamese formatted amounts and sorts time within a day', () => {
    const rows = [row('early', { time: '08:00:00', description: 'Ăn uống', tags: ['Sáng'], amount: 50000 }), row('late', { time: '20:30:00', category: 'Khác', description: 'Khác' }), row('legacy', { time: null, category: 'Khác' })];
    expect(filterTransactions(rows, { ...defaultTransactionFilters(), search: 'an uong' }, today).map(item => item.id)).toEqual(['early']);
    expect(filterTransactions(rows, { ...defaultTransactionFilters(), search: 'sang' }, today).map(item => item.id)).toEqual(['early']);
    expect(filterTransactions(rows, { ...defaultTransactionFilters(), search: '50.000' }, today).map(item => item.id)).toEqual(['early']);
    expect(filterTransactions(rows, defaultTransactionFilters(), today).map(item => item.id)).toEqual(['late', 'early', 'legacy']);
    expect(transactionGroupLabel('2026-12-21', '2026-12-21')).toBe('Hôm nay · 21/12/2026');
  });

  it('filters debt-linked transfers by their income or expense flow', () => {
    const rows = [
      row('salary', { type: 'income', category: 'Lương' }),
      row('collect', { type: 'transfer', category: 'Nợ', transferDirection: 'debt_collection' }),
      row('repay', { type: 'transfer', category: 'Nợ', transferDirection: 'debt_payment' }),
      row('save', { type: 'transfer', category: 'Tiết kiệm', transferDirection: 'deposit' }),
    ];
    expect(filterTransactions(rows, { ...defaultTransactionFilters(), type: 'income' }, today).map(item => item.id)).toEqual(['collect', 'salary']);
    expect(filterTransactions(rows, { ...defaultTransactionFilters(), type: 'expense' }, today).map(item => item.id)).toEqual(['repay']);
    expect(filterTransactions(rows, { ...defaultTransactionFilters(), type: 'transfer' }, today).map(item => item.id)).toEqual(['save']);
  });

  it('returns distinct linked source labels and canonical destinations', () => {
    expect(transactionSource({ savingsMovementId: 'm', transferDirection: 'deposit' })).toEqual({ label: 'Từ quỹ tiết kiệm · Nạp tiền', path: '/investments?tab=savings' });
    expect(transactionSource({ debtPaymentId: 'p', transferDirection: 'debt_collection' })).toEqual({ label: 'Từ khoản nợ · Thu nợ', path: '/budgets?tab=debts' });
    expect(transactionSource({})).toBeNull();
  });

  it('persists filters and drafts per user without leaking between accounts', () => {
    writeTransactionFilters('one', { ...defaultTransactionFilters(), date: 'all', search: 'cà phê' });
    expect(readTransactionFilters('one')).toMatchObject({ date: 'all', search: 'cà phê' }); expect(readTransactionFilters('two').date).toBe('month');
    const form = { ...emptyTransactionForm(['Ăn uống'], []), amount: '50000' };
    writeTransactionDraft('one', 'finance:new', form); expect(readTransactionDraft('one', 'finance:new')).toEqual(form); expect(readTransactionDraft('two', 'finance:new')).toBeNull();
    writeTransactionDraft('one', 'finance:new', null); expect(readTransactionDraft('one', 'finance:new')).toBeNull();
  });
});
