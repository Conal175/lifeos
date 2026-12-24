import { endOfMonth, endOfWeek, endOfYear, format, startOfMonth, startOfWeek, startOfYear } from 'date-fns';
import type { Budget, Transaction, TransactionType } from '../types';
import { calendarDate, getLocalDateString, getLocalDateTimeString, parseLocalDate, todayDate } from './date';
import { transactionFlowType } from './finance';

export interface TransactionForm {
  type: TransactionType;
  amount: string;
  category: string;
  description: string;
  tags: string;
  date: string;
  time: string;
}

export type TransactionDateFilter = 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';
export interface TransactionFilters {
  type: 'all' | TransactionType;
  date: TransactionDateFilter;
  from: string;
  to: string;
  categories: string[];
  tags: string[];
  search: string;
  sortBy: 'date' | 'amount';
  sortOrder: 'asc' | 'desc';
}

export const transactionTypeLabels: Record<TransactionType, string> = { income: 'Thu', expense: 'Chi', transfer: 'Chuyển nội bộ' };
export const transactionTypeFormLabels: Record<TransactionType, string> = { income: 'Thu nhập', expense: 'Chi tiêu', transfer: 'Chuyển tiền' };
/** Nhãn hiển thị theo dòng tiền: giao dịch nợ liên kết được đặt tên là thu nợ/trả nợ thay vì chuyển nội bộ. */
export function transactionFlowLabel(transaction: Pick<Transaction, 'type' | 'transferDirection'>): string {
  const flow = transactionFlowType(transaction);
  if (transaction.type === 'transfer' && flow !== 'transfer') return flow === 'income' ? 'Thu nợ' : 'Trả nợ';
  return transactionTypeLabels[transaction.type];
}
export const transactionDateLabels: Record<TransactionDateFilter, string> = { all: 'Tất cả thời gian', today: 'Hôm nay', week: 'Tuần này', month: 'Tháng này', year: 'Năm này', custom: 'Tùy chọn' };
export const defaultTransactionFilters = (): TransactionFilters => ({ type: 'all', date: 'month', from: '', to: '', categories: [], tags: [], search: '', sortBy: 'date', sortOrder: 'desc' });
export const clearedTransactionFilters = (): TransactionFilters => ({ ...defaultTransactionFilters(), date: 'all' });

export function transactionCategories(budgets: Pick<Budget, 'category' | 'name'>[], transactions: Pick<Transaction, 'category'>[]): string[] {
  const budget = budgets.map(item => item.category || item.name).filter(Boolean);
  const historical = transactions.map(item => item.category).filter(Boolean);
  return Array.from(new Set([...(budget.length ? budget : ['Chưa phân loại']), ...historical, 'Lãi ngân hàng']));
}

export function transactionDateTimeKey(transaction: Pick<Transaction, 'date' | 'time'>): string {
  return `${calendarDate(transaction.date)}T${normalizeTransactionTime(transaction.time || '') || ''}`;
}

export function recentTransactionCategories(transactions: Pick<Transaction, 'category' | 'type' | 'date' | 'time'>[], type: TransactionType, limit = 3): string[] {
  const sorted = [...transactions].sort((a, b) => transactionDateTimeKey(b).localeCompare(transactionDateTimeKey(a)));
  return Array.from(new Set(sorted.filter(item => item.type === type && item.category).map(item => item.category))).slice(0, limit);
}

export function defaultTransactionCategory(categories: string[], recent: string[]): string {
  return recent.find(category => categories.includes(category)) || categories[0] || 'Chưa phân loại';
}

export function emptyTransactionForm(categories: string[] = [], recent: string[] = [], type: TransactionType = 'expense', now = new Date()): TransactionForm {
  const [date, time] = getLocalDateTimeString(now).split('T');
  return { type, amount: '', category: defaultTransactionCategory(categories, recent), description: '', tags: '', date, time };
}

export function transactionFormFrom(transaction: Transaction): TransactionForm {
  return { type: transaction.type, amount: String(transaction.amount), category: transaction.category, description: transaction.description || '', tags: transaction.tags?.join(', ') || '', date: calendarDate(transaction.date), time: transaction.time || '' };
}

export function continueTransactionForm(form: TransactionForm): TransactionForm {
  return { ...form, amount: '', description: '', tags: '' };
}

export function transactionFormDirty(form: TransactionForm, baseline?: TransactionForm | null): boolean {
  return !baseline || (Object.keys(form) as (keyof TransactionForm)[]).some(key => form[key] !== baseline[key]);
}

/** Dot groups of three are Vietnamese thousands; a comma (or an unambiguous dot) is decimal. */
export function parseTransactionAmount(value: string | number): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 && Math.abs(value * 100 - Math.round(value * 100)) < 0.000001 ? Math.round(value * 100) / 100 : null;
  const input = value.trim();
  if (!input) return null;
  let normalized = '';
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(input)) normalized = input.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(?:\.\d{3})+$/.test(input)) normalized = input.replace(/\./g, '');
  else if (/^\d+,\d{1,2}$/.test(input)) normalized = input.replace(',', '.');
  else if (/^\d+\.\d{1,2}$/.test(input) || /^\d+$/.test(input)) normalized = input;
  else if (/^\d{1,3}(?:[ \u00a0]\d{3})+(?:,\d{1,2})?$/.test(input)) normalized = input.replace(/[ \u00a0]/g, '').replace(',', '.');
  else return null;
  return parseTransactionAmount(Number(normalized));
}

export function formatTransactionAmountInput(value: string): string {
  const amount = parseTransactionAmount(value);
  if (amount === null) return value;
  const fraction = value.match(/[,\.]([0-9]{1,2})$/)?.[1];
  return amount.toLocaleString('vi-VN', { minimumFractionDigits: fraction?.length || 0, maximumFractionDigits: 2 });
}

export function validTransactionDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1) return false;
  const date = new Date(0); date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function normalizeTransactionTime(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) return null;
  return value.length === 5 ? `${value}:00` : value;
}

export function transactionValidation(form: TransactionForm, editing = false): string {
  if (parseTransactionAmount(form.amount) === null) return 'Số tiền phải lớn hơn 0 và tối đa 2 chữ số thập phân.';
  if (!validTransactionDate(form.date)) return 'Vui lòng chọn ngày giao dịch hợp lệ.';
  if ((!editing || form.time) && !normalizeTransactionTime(form.time)) return 'Vui lòng chọn giờ giao dịch hợp lệ (giờ Việt Nam).';
  return '';
}

export function transactionFormData(form: TransactionForm, fallback: string) {
  return { type: form.type, amount: parseTransactionAmount(form.amount)!, category: form.category || fallback, description: form.description, tags: form.tags.split(',').map(tag => tag.trim()).filter(Boolean), date: form.date, time: normalizeTransactionTime(form.time) };
}

export function transactionDateRange(filter: TransactionDateFilter, from = '', to = '', today = todayDate()): { start?: string; end?: string } | null {
  switch (filter) {
    case 'today': return { start: calendarDate(today), end: calendarDate(today) };
    case 'week': return { start: calendarDate(startOfWeek(today, { weekStartsOn: 1 })), end: calendarDate(endOfWeek(today, { weekStartsOn: 1 })) };
    case 'month': return { start: calendarDate(startOfMonth(today)), end: calendarDate(endOfMonth(today)) };
    case 'year': return { start: calendarDate(startOfYear(today)), end: calendarDate(endOfYear(today)) };
    case 'custom': return from || to ? { ...(from ? { start: from } : {}), ...(to ? { end: to } : {}) } : null;
    default: return null;
  }
}

export function invalidTransactionDateRange(filters: TransactionFilters): boolean {
  return filters.date === 'custom' && Boolean(filters.from && filters.to && filters.from > filters.to);
}

function fold(value: string): string {
  return value.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

export function transactionMatchesSearch(transaction: Transaction, search: string): boolean {
  const term = fold(search.trim());
  if (!term) return true;
  if (fold(transaction.description || '').includes(term) || fold(transaction.category || '').includes(term) || transaction.tags?.some(tag => fold(tag).includes(term))) return true;
  const raw = String(transaction.amount); const formatted = transaction.amount.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
  if (raw.includes(term) || formatted.includes(term)) return true;
  return /^[\d.,\s]+$/.test(term) && raw.replace(/\D/g, '').includes(term.replace(/\D/g, '')) && Boolean(term.replace(/\D/g, ''));
}

export function filterTransactions(transactions: Transaction[], filters: TransactionFilters, today = todayDate()): Transaction[] {
  const range = transactionDateRange(filters.date, filters.from, filters.to, today);
  if (filters.date === 'custom' && (!range || invalidTransactionDateRange(filters))) return [];
  const result = transactions.filter(transaction => {
    const date = calendarDate(transaction.date);
    return (filters.type === 'all' || transactionFlowType(transaction) === filters.type) && transactionMatchesSearch(transaction, filters.search) && (!range || ((!range.start || date >= range.start) && (!range.end || date <= range.end))) && (!filters.categories.length || filters.categories.includes(transaction.category)) && (!filters.tags.length || transaction.tags?.some(tag => filters.tags.includes(tag)));
  });
  return result.sort((a, b) => {
    const comparison = filters.sortBy === 'date' ? transactionDateTimeKey(a).localeCompare(transactionDateTimeKey(b)) : a.amount - b.amount;
    return comparison ? (filters.sortOrder === 'desc' ? -comparison : comparison) : a.id.localeCompare(b.id);
  });
}

export function transactionScope(filters: TransactionFilters, today = todayDate()): string {
  const range = transactionDateRange(filters.date, filters.from, filters.to, today);
  if (filters.date === 'all') return 'Toàn bộ lịch sử';
  if (filters.date === 'today') return `Hôm nay · ${format(today, 'dd/MM/yyyy')}`;
  if (filters.date === 'week' && range?.start && range.end) return `Tuần ${format(parseLocalDate(range.start), 'dd/MM')}–${format(parseLocalDate(range.end), 'dd/MM/yyyy')}`;
  if (filters.date === 'month') return `Tháng ${format(today, 'MM/yyyy')}`;
  if (filters.date === 'year') return `Năm ${format(today, 'yyyy')}`;
  if (invalidTransactionDateRange(filters)) return 'Khoảng ngày không hợp lệ';
  if (!range) return 'Khoảng ngày tùy chọn';
  const date = (value: string) => format(parseLocalDate(value), 'dd/MM/yyyy');
  if (range.start && range.end) return `${date(range.start)} – ${date(range.end)}`;
  return range.start ? `Từ ${date(range.start)}` : `Đến ${date(range.end!)}`;
}

export function transactionGroupLabel(date: string, today = getLocalDateString()): string {
  const display = format(parseLocalDate(date), 'dd/MM/yyyy');
  return date === today ? `Hôm nay · ${display}` : display;
}

export function transactionSource(transaction: Pick<Transaction, 'savingsMovementId' | 'debtPaymentId' | 'transferDirection'>): { label: string; path: string } | null {
  if (transaction.savingsMovementId) return { label: transaction.transferDirection === 'deposit' ? 'Từ quỹ tiết kiệm · Nạp tiền' : transaction.transferDirection === 'withdraw' ? 'Từ quỹ tiết kiệm · Rút tiền' : 'Từ quỹ tiết kiệm', path: '/investments?tab=savings' };
  if (transaction.debtPaymentId) return { label: transaction.transferDirection === 'debt_payment' ? 'Từ khoản nợ · Trả nợ' : transaction.transferDirection === 'debt_collection' ? 'Từ khoản nợ · Thu nợ' : 'Từ khoản nợ', path: '/budgets?tab=debts' };
  return null;
}

const filtersKey = (userId: string) => `lifeos:transaction-filters:${userId}`;
const draftKey = (userId: string, scope: string) => `lifeos:transaction-draft:${userId}:${scope}`;

export function readTransactionFilters(userId?: string): TransactionFilters {
  const fallback = defaultTransactionFilters();
  if (!userId) return fallback;
  try {
    const stored = JSON.parse(sessionStorage.getItem(filtersKey(userId)) || 'null') as Partial<TransactionFilters> | null;
    if (!stored || typeof stored !== 'object') return fallback;
    return { type: ['all', 'income', 'expense', 'transfer'].includes(String(stored.type)) ? stored.type as TransactionFilters['type'] : fallback.type, date: ['all', 'today', 'week', 'month', 'year', 'custom'].includes(String(stored.date)) ? stored.date as TransactionDateFilter : fallback.date, from: typeof stored.from === 'string' && validTransactionDate(stored.from) ? stored.from : '', to: typeof stored.to === 'string' && validTransactionDate(stored.to) ? stored.to : '', categories: Array.isArray(stored.categories) ? stored.categories.filter(item => typeof item === 'string') : [], tags: Array.isArray(stored.tags) ? stored.tags.filter(item => typeof item === 'string') : [], search: typeof stored.search === 'string' ? stored.search : '', sortBy: stored.sortBy === 'amount' ? 'amount' : 'date', sortOrder: stored.sortOrder === 'asc' ? 'asc' : 'desc' };
  } catch { return fallback; }
}

export function writeTransactionFilters(userId: string | undefined, filters: TransactionFilters): void {
  if (!userId) return;
  try { sessionStorage.setItem(filtersKey(userId), JSON.stringify(filters)); } catch { /* Filtering still works when storage is unavailable. */ }
}

export function readTransactionDraft(userId: string | undefined, scope: string): TransactionForm | null {
  if (!userId) return null;
  try {
    const stored = JSON.parse(sessionStorage.getItem(draftKey(userId, scope)) || 'null') as TransactionForm | null;
    if (!stored || !['income', 'expense', 'transfer'].includes(stored.type) || !['amount', 'category', 'description', 'tags', 'date', 'time'].every(key => typeof stored[key as keyof TransactionForm] === 'string')) return null;
    return stored;
  } catch { return null; }
}

export function writeTransactionDraft(userId: string | undefined, scope: string, form: TransactionForm | null): void {
  if (!userId) return;
  try { if (form) sessionStorage.setItem(draftKey(userId, scope), JSON.stringify(form)); else sessionStorage.removeItem(draftKey(userId, scope)); } catch { /* The current form still remains available when storage is unavailable. */ }
}
