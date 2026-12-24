import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { Edit2, Filter, MoreHorizontal, Plus, Search, Trash2, X } from 'lucide-react';
import { format } from 'date-fns';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import type { Budget, Transaction } from '../types';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel, type AiApplySelection } from '../components/AiActionPanel';
import { TransactionFields } from '../components/TransactionFields';
import { calendarDate, parseLocalDate } from '../utils/date';
import { isLinkedTransaction, summarizeTransactions, transactionFlowType } from '../utils/finance';
import { clearedTransactionFilters, continueTransactionForm, defaultTransactionCategory, emptyTransactionForm, filterTransactions, invalidTransactionDateRange, readTransactionDraft, readTransactionFilters, recentTransactionCategories, transactionCategories, transactionDateLabels, transactionDateRange, transactionFormData, transactionFormDirty, transactionFormFrom, transactionFlowLabel, transactionGroupLabel, transactionScope, transactionSource, transactionTypeLabels, transactionValidation, writeTransactionDraft, writeTransactionFilters, type TransactionDateFilter, type TransactionFilters, type TransactionForm } from '../utils/transactions';

const pageSize = 25;
const fieldClass = 'min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 dark:border-slate-600 dark:bg-slate-700 dark:text-white';
const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700';
const primaryClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';
const iconClass = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700';

function focusable(root: HTMLElement | null): HTMLElement[] {
  return Array.from(root?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]') || []).filter(item => !item.closest('[hidden], [aria-hidden="true"]') && (item.tagName === 'SUMMARY' || !item.closest('details:not([open])')));
}
function visible(element: HTMLElement | null): boolean {
  if (!element) return false;
  for (let current: HTMLElement | null = element; current; current = current.parentElement) if (current.hidden || getComputedStyle(current).display === 'none') return false;
  return true;
}
function actionFocus(element: HTMLElement | null): HTMLElement | null {
  if (typeof window.matchMedia !== 'function' || !window.matchMedia('(max-width: 767px)').matches) return element;
  const trigger = element?.closest('[data-transaction-actions]')?.querySelector<HTMLButtonElement>('button[aria-expanded]');
  return trigger && visible(trigger) ? trigger : element;
}

export function Finance() {
  const { user } = useApp();
  const inRouter = useInRouterContext();
  const { data: transactions = [], isLoading: loadT, addRecord, updateRecord, deleteRecord, error: transactionError, mutationError, isSaving, refetch } = useTableData<Transaction>('transactions');
  const { data: budgets = [], isLoading: loadB, error: budgetError, refetch: refetchBudgets } = useTableData<Budget>('budgets');
  const isLoading = loadT || loadB;
  const categories = useMemo(() => transactionCategories(budgets, transactions), [budgets, transactions]);
  const allTags = useMemo(() => Array.from(new Set(transactions.flatMap(transaction => transaction.tags || []))), [transactions]);
  const [filters, setFilters] = useState<TransactionFilters>(() => readTransactionFilters(user?.id));
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [showModal, setShowModal] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<string | null>(null);
  const [formData, setFormData] = useState<TransactionForm>(() => emptyTransactionForm());
  const [baseline, setBaseline] = useState<TransactionForm | null>(null);
  const [validationError, setValidationError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');
  const [draftNotice, setDraftNotice] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [actionMenu, setActionMenu] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const deleteDialog = useRef<HTMLDivElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const deleteFocus = useRef<HTMLElement | null>(null);
  const busy = useRef(false);
  const deleteBusy = useRef(false);
  const editorClose = useRef<() => void>(() => {});
  const deleteClose = useRef<() => void>(() => {});
  const scope = (id: string | null) => id ? `finance:${id}` : 'finance:new';
  const dirty = transactionFormDirty(formData, baseline);
  const recent = useMemo(() => recentTransactionCategories(transactions, formData.type), [transactions, formData.type]);
  const filteredTransactions = useMemo(() => filterTransactions(transactions, filters), [transactions, filters]);
  const { net: filteredBalance, income: totalIncome, expense: totalExpense, transfer: totalTransfer } = summarizeTransactions(filteredTransactions);
  const unavailable = Boolean(transactionError && transactions.length === 0);
  const totalPages = Math.max(1, Math.ceil(filteredTransactions.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visibleTransactions = filteredTransactions.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const invalidDateRange = invalidTransactionDateRange(filters);
  const scopeLabel = transactionScope(filters);
  const hasFilters = filters.type !== 'all' || filters.date !== 'all' || Boolean(filters.search.trim() || filters.categories.length || filters.tags.length || filters.sortBy !== 'date' || filters.sortOrder !== 'desc');
  const advancedCount = Number(filters.date === 'year' || filters.date === 'custom') + Number(filters.categories.length > 0) + Number(filters.tags.length > 0) + Number(filters.sortBy !== 'date' || filters.sortOrder !== 'desc');
  const updateFilters = (patch: Partial<TransactionFilters>) => setFilters(previous => ({ ...previous, ...patch }));
  const resetFilters = () => setFilters(clearedTransactionFilters());

  useEffect(() => { writeTransactionFilters(user?.id, filters); setPage(1); }, [user?.id, filters]);
  useEffect(() => { if (showModal) writeTransactionDraft(user?.id, scope(editingTransaction), dirty ? formData : null); }, [showModal, dirty, user?.id, editingTransaction, formData]);
  useEffect(() => {
    if (!actionMenu) return;
    const close = (event: MouseEvent) => { if (event.target instanceof Element && !event.target.closest('[data-transaction-actions]')) setActionMenu(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setActionMenu(null); };
    document.addEventListener('click', close); window.addEventListener('keydown', escape);
    return () => { document.removeEventListener('click', close); window.removeEventListener('keydown', escape); };
  }, [actionMenu]);

  const restoreFocus = (previous: HTMLElement | null, fallback?: HTMLElement | null) => {
    if (previous?.isConnected && previous !== document.body && visible(previous)) previous.focus(); else fallback?.focus();
  };
  const closeEditor = () => {
    if (busy.current) return;
    if (dirty) writeTransactionDraft(user?.id, scope(editingTransaction), formData);
    setShowModal(false); setEditingTransaction(null); setValidationError(''); setDraftNotice(false); restoreFocus(previousFocus.current, addButton.current);
  };
  const closeDelete = () => { if (deleteBusy.current) return; setDeleteTarget(null); setDeleteError(''); restoreFocus(deleteFocus.current, addButton.current); };
  editorClose.current = closeEditor; deleteClose.current = closeDelete;

  useEffect(() => {
    if (!showModal && !deleteTarget) return;
    const previous = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const focus = window.setTimeout(() => { if (deleteTarget) cancelDelete.current?.focus(); else amountInput.current?.focus(); }, 0);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); if (deleteTarget) deleteClose.current(); else editorClose.current(); }
      if (event.key === 'Tab') {
        const elements = focusable(deleteTarget ? deleteDialog.current : editor.current);
        if (!elements.length) return; const first = elements[0]; const last = elements[elements.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', keydown);
    return () => { window.clearTimeout(focus); window.removeEventListener('keydown', keydown); document.body.style.overflow = previous; };
  }, [showModal, deleteTarget]);

  const openCreate = () => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const draft = readTransactionDraft(user?.id, scope(null));
    const form = draft || emptyTransactionForm(categories, recentTransactionCategories(transactions, 'expense'));
    setFormData(form); setBaseline(draft ? null : form); setEditingTransaction(null); setValidationError(''); setSaveError(''); setDraftNotice(Boolean(draft)); setNotice(''); setShowModal(true);
  };
  const handleEdit = (transaction: Transaction) => {
    if (isLinkedTransaction(transaction)) return;
    previousFocus.current = actionFocus(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const draft = readTransactionDraft(user?.id, scope(transaction.id)); const form = draft || transactionFormFrom(transaction);
    setFormData(form); setBaseline(draft ? null : form); setEditingTransaction(transaction.id); setValidationError(''); setSaveError(''); setDraftNotice(Boolean(draft)); setNotice(''); setActionMenu(null); setShowModal(true);
  };
  const changeForm = (next: TransactionForm) => {
    if (next.type !== formData.type) {
      const suggested = recentTransactionCategories(transactions, next.type);
      next = { ...next, category: suggested[0] || (categories.includes(next.category) ? next.category : defaultTransactionCategory(categories, suggested)) };
    }
    setFormData(next); setValidationError(''); setSaveError('');
  };
  const discardDraft = () => {
    writeTransactionDraft(user?.id, scope(editingTransaction), null);
    setShowModal(false); setEditingTransaction(null); setValidationError(''); setDraftNotice(false); restoreFocus(previousFocus.current, addButton.current);
  };
  const handleSubmit = async (event?: FormEvent, again = false) => {
    event?.preventDefault(); if (busy.current) return;
    const validation = transactionValidation(formData, Boolean(editingTransaction));
    if (validation) { setValidationError(validation); if (validation.startsWith('Số tiền')) amountInput.current?.focus(); return; }
    setValidationError(''); setSaveError(''); busy.current = true;
    const data = transactionFormData(formData, defaultTransactionCategory(categories, recent));
    let saved = false;
    try { saved = editingTransaction ? await updateRecord({ id: editingTransaction, data }) : await addRecord({ ...data, userId: user?.id }); }
    catch { saved = false; }
    finally { busy.current = false; }
    if (!saved) { setSaveError('Không thể lưu giao dịch. Dữ liệu đã nhập vẫn được giữ; vui lòng thử lại.'); return; }
    writeTransactionDraft(user?.id, scope(editingTransaction), null);
    const range = transactionDateRange(filters.date, filters.from, filters.to);
    const outside = range && ((range.start && data.date < range.start) || (range.end && data.date > range.end));
    const message = `${editingTransaction ? 'Đã cập nhật giao dịch.' : 'Đã thêm giao dịch.'}${outside ? ' Giao dịch nằm ngoài bộ lọc ngày hiện tại.' : ''}`;
    setNotice(message); setDraftNotice(false);
    if (again && !editingTransaction) { const next = continueTransactionForm(formData); setFormData(next); setBaseline(next); window.setTimeout(() => amountInput.current?.focus(), 0); }
    else { setShowModal(false); setEditingTransaction(null); restoreFocus(previousFocus.current, addButton.current); }
  };
  const openDelete = (transaction: Transaction) => {
    if (isLinkedTransaction(transaction)) return;
    deleteFocus.current = actionFocus(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setDeleteTarget(transaction); setDeleteError(''); setActionMenu(null);
  };
  const confirmDelete = async () => {
    if (!deleteTarget || deleteBusy.current || isLinkedTransaction(deleteTarget)) return;
    deleteBusy.current = true; setDeleteError('');
    let saved = false;
    try { saved = await deleteRecord(deleteTarget.id); } catch { saved = false; } finally { deleteBusy.current = false; }
    if (saved) { setDeleteTarget(null); setNotice('Đã xóa giao dịch.'); restoreFocus(deleteFocus.current, addButton.current); }
    else setDeleteError('Không thể xóa giao dịch. Vui lòng thử lại.');
  };
  const applyCategory = async (selection: AiApplySelection) => {
    const category = selection.categories?.[0];
    if (!category || !categories.includes(category)) throw new Error('Danh mục không có trong danh sách hiện tại. Vui lòng chọn danh mục khác.');
    setFormData(previous => ({ ...previous, category }));
    return `Đã chọn danh mục “${category}” trong biểu mẫu; giao dịch chưa được lưu.`;
  };
  const sourceLink = (transaction: Transaction) => {
    const source = transactionSource(transaction); if (!source) return null;
    const content = <>{source.label}<span aria-hidden="true" className="ml-1 text-indigo-600 dark:text-indigo-400">↗</span></>;
    const className = 'inline-flex min-h-11 items-center rounded-lg text-xs font-semibold text-slate-600 hover:text-indigo-600 hover:underline dark:text-slate-300 dark:hover:text-indigo-300';
    return inRouter ? <Link to={source.path} title="Mở phần nguồn để sửa hoặc hoàn tác" className={className}>{content}</Link> : <a href={source.path} title="Mở phần nguồn để sửa hoặc hoàn tác" className={className}>{content}</a>;
  };
  const emptyMessage = transactionError ? 'Không thể hiển thị giao dịch. Vui lòng thử lại.' : invalidDateRange ? 'Khoảng ngày không hợp lệ.' : filters.date === 'custom' && !filters.from && !filters.to ? 'Chọn ít nhất một ngày để lọc.' : transactions.length === 0 ? 'Chưa có giao dịch nào' : 'Không có giao dịch phù hợp với bộ lọc.';

  if (isLoading) return <div className="p-6 flex justify-center"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>;

  return <div className="space-y-6 p-4 md:p-6">
    <DataFeedback error={transactionError || budgetError} mutationError={!showModal && !deleteTarget ? mutationError : null} onRetry={() => { if (transactionError) refetch(); if (budgetError) refetchBudgets(); }} />
    <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
      <div><h1 className="text-2xl font-bold text-gray-900 dark:text-white">💰 Giao dịch Thu - Chi</h1><p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Quản lý và theo dõi các giao dịch tài chính của bạn</p></div>
      <button ref={addButton} type="button" onClick={openCreate} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-5 py-2.5 font-medium text-white shadow-lg transition hover:from-indigo-700 hover:to-purple-700"><Plus className="h-5 w-5" /> Thêm giao dịch</button>
    </div>
    {notice && !showModal && <p role="status" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label="Đóng thông báo" className="rounded p-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"><X className="h-4 w-4" /></button></p>}

    <section aria-label="Tìm và lọc giao dịch" className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" /><input type="search" aria-label="Tìm giao dịch" placeholder="Tìm mô tả, danh mục hoặc số tiền" value={filters.search} onChange={event => updateFilters({ search: event.target.value })} className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-10 pr-11 text-sm text-slate-900 focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-gray-800 dark:text-white" />{filters.search && <button type="button" aria-label="Xóa tìm kiếm" onClick={() => updateFilters({ search: '' })} className="absolute right-1 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"><X className="h-4 w-4" /></button>}</div>
        <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)} className={`${buttonClass} ${showFilters || advancedCount ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/35 dark:text-indigo-300' : ''}`}><Filter className="h-4 w-4" /> Bộ lọc nâng cao{advancedCount > 0 && <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs text-white">{advancedCount}</span>}</button>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc loại giao dịch">{(['all', 'income', 'expense', 'transfer'] as const).map(type => <button key={type} type="button" aria-pressed={filters.type === type} onClick={() => updateFilters({ type })} className={`min-h-10 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${filters.type === type ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-gray-800 dark:text-slate-300 dark:hover:text-indigo-300'}`}>{type === 'all' ? 'Tất cả' : transactionTypeLabels[type]}</button>)}</div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc thời gian">{(['month', 'week', 'today', 'all'] as const).map(date => <button key={date} type="button" aria-pressed={filters.date === date} onClick={() => updateFilters({ date })} className={`min-h-10 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${filters.date === date ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300' : 'border border-slate-200 bg-white text-slate-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-gray-800 dark:text-slate-300 dark:hover:text-indigo-300'}`}>{transactionDateLabels[date]}</button>)}</div>
      {showFilters && <div className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-gray-800">
        <select aria-label="Khoảng ngày" value={filters.date} onChange={event => updateFilters({ date: event.target.value as TransactionDateFilter })} className={fieldClass}>{Object.entries(transactionDateLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        {filters.date === 'custom' && <><input aria-label="Từ ngày" type="date" value={filters.from} onChange={event => updateFilters({ from: event.target.value })} className={fieldClass} /><input aria-label="Đến ngày" type="date" value={filters.to} onChange={event => updateFilters({ to: event.target.value })} className={fieldClass} /></>}
        <select aria-label="Danh mục" value={filters.categories[0] || ''} onChange={event => updateFilters({ categories: event.target.value ? [event.target.value] : [] })} className={fieldClass}><option value="">Tất cả danh mục</option>{categories.map(category => <option key={category} value={category}>{category}</option>)}</select>
        <select aria-label="Thẻ" value={filters.tags[0] || ''} onChange={event => updateFilters({ tags: event.target.value ? [event.target.value] : [] })} className={fieldClass}><option value="">Tất cả thẻ</option>{allTags.map(tag => <option key={tag} value={tag}>{tag}</option>)}</select>
        <select aria-label="Sắp xếp" value={filters.sortBy} onChange={event => updateFilters({ sortBy: event.target.value as TransactionFilters['sortBy'] })} className={fieldClass}><option value="date">Ngày</option><option value="amount">Số tiền</option></select>
        <button type="button" onClick={() => updateFilters({ sortOrder: filters.sortOrder === 'desc' ? 'asc' : 'desc' })} className={buttonClass}>{filters.sortOrder === 'desc' ? 'Giảm dần' : 'Tăng dần'}</button>
        <button type="button" onClick={resetFilters} className="min-h-11 px-2 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Đặt lại</button>
        {invalidDateRange && <p role="alert" className="w-full text-sm text-red-600 dark:text-red-400">Ngày bắt đầu không được sau ngày kết thúc.</p>}
        {filters.date === 'custom' && !filters.from && !filters.to && <p className="w-full text-xs text-gray-500">Chọn ít nhất một ngày để lọc.</p>}
      </div>}
      <div className="flex flex-wrap items-center gap-2 text-xs" aria-label="Bộ lọc đang bật">
        {filters.date !== 'all' && <button type="button" aria-label="Bỏ lọc ngày" onClick={() => updateFilters({ date: 'all' })} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">{filters.date === 'custom' ? scopeLabel : transactionDateLabels[filters.date]}<X className="h-3 w-3" /></button>}
        {filters.type !== 'all' && <button type="button" aria-label="Bỏ lọc loại" onClick={() => updateFilters({ type: 'all' })} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">{transactionTypeLabels[filters.type]}<X className="h-3 w-3" /></button>}
        {filters.categories.map(category => <button key={category} type="button" aria-label={`Bỏ danh mục ${category}`} onClick={() => updateFilters({ categories: filters.categories.filter(item => item !== category) })} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">{category}<X className="h-3 w-3" /></button>)}
        {filters.tags.map(tag => <button key={tag} type="button" aria-label={`Bỏ thẻ ${tag}`} onClick={() => updateFilters({ tags: filters.tags.filter(item => item !== tag) })} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">#{tag}<X className="h-3 w-3" /></button>)}
        {filters.search.trim() && <button type="button" aria-label="Bỏ lọc tìm kiếm" onClick={() => updateFilters({ search: '' })} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">Tìm: {filters.search.trim()}<X className="h-3 w-3" /></button>}
        {hasFilters && <button type="button" onClick={resetFilters} className="min-h-8 px-2 font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Xóa lọc</button>}
        <span className="ml-auto text-sm text-slate-500 dark:text-slate-400">{scopeLabel} · {filteredTransactions.length} giao dịch</span>
      </div>
    </section>

    <section aria-label="Tổng theo bộ lọc" className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-gray-800 sm:p-5"><p className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400 sm:text-sm">Thu – chi trong kỳ (theo lọc)</p><p className="mb-1 text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">{scopeLabel}; không có số dư đầu kỳ/tài khoản.</p><p className={`break-words text-lg font-bold sm:text-2xl ${filteredBalance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>{unavailable ? '—' : `${filteredBalance >= 0 ? '+' : ''}${filteredBalance.toLocaleString('vi-VN')} ₫`}</p></div>
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-gray-800 sm:p-5"><p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400 sm:text-sm">Tổng thu</p><p className="break-words text-lg font-bold text-green-600 dark:text-green-400 sm:text-2xl">{unavailable ? '—' : `+${totalIncome.toLocaleString('vi-VN')} ₫`}</p></div>
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-gray-800 sm:p-5"><p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400 sm:text-sm">Tổng chi</p><p className="break-words text-lg font-bold text-red-600 dark:text-red-400 sm:text-2xl">{unavailable ? '—' : `-${totalExpense.toLocaleString('vi-VN')} ₫`}</p></div>
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-gray-800 sm:p-5"><p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400 sm:text-sm">Chuyển tiền nội bộ</p><p className="break-words text-lg font-bold text-blue-600 dark:text-blue-400 sm:text-2xl">{unavailable ? '—' : `${totalTransfer.toLocaleString('vi-VN')} ₫`}</p><p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">Không tính vào thu/chi.</p></div>
    </section>

    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-gray-800">
      <div className="md:overflow-x-auto"><table className="block w-full md:table" aria-label="Danh sách giao dịch">
        <thead className="hidden bg-gray-50 dark:bg-gray-700/50 md:table-header-group"><tr><th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Ngày</th><th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Loại</th><th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Danh mục</th><th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Mô tả</th><th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Tags</th><th className="px-4 py-3 text-right text-sm font-semibold text-gray-600 dark:text-gray-300">Số tiền</th><th className="px-4 py-3 text-right text-sm font-semibold text-gray-600 dark:text-gray-300">Thao tác</th></tr></thead>
        <tbody className="block divide-y divide-slate-100 dark:divide-slate-700 md:table-row-group">
          {filteredTransactions.length === 0 ? <tr className="block md:table-row"><td colSpan={7} className="block px-4 py-12 text-center text-gray-500 md:table-cell">{emptyMessage}{!transactionError && transactions.length > 0 && !invalidDateRange && (filters.date !== 'custom' || filters.from || filters.to) && <button type="button" onClick={resetFilters} className="mt-3 min-h-11 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Đặt lại bộ lọc</button>}{!transactionError && transactions.length === 0 && <button type="button" onClick={openCreate} className="mt-3 min-h-11 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Thêm giao dịch đầu tiên</button>}</td></tr> : visibleTransactions.map((transaction, index) => {
            const date = calendarDate(transaction.date); const previous = index > 0 ? calendarDate(visibleTransactions[index - 1].date) : '';
            const linked = isLinkedTransaction(transaction); const menu = actionMenu === transaction.id;
            const flow = transactionFlowType(transaction);
            const typeClass = flow === 'income' ? 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-300' : flow === 'transfer' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' : 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300';
            const amountClass = flow === 'income' ? 'text-green-600 dark:text-green-400' : flow === 'transfer' ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400';
            return <Fragment key={transaction.id}>
              {filters.sortBy === 'date' && date !== previous && <tr className="table-row md:hidden"><td colSpan={7} className="bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900/40 dark:text-slate-400">{transactionGroupLabel(date)}</td></tr>}
              <tr className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-3 hover:bg-gray-50 dark:border-slate-700 dark:hover:bg-gray-700/50 md:table-row md:border-0 md:px-0 md:py-0">
                <td className="col-start-1 row-start-3 block text-xs text-slate-500 dark:text-slate-400 md:table-cell md:px-4 md:py-3 md:text-sm md:font-medium md:text-slate-900 md:dark:text-white"><span className={`${filters.sortBy === 'amount' ? '' : 'hidden md:inline'}`}>{format(parseLocalDate(transaction.date), 'dd/MM/yyyy')}</span>{transaction.time && <span className={`${filters.sortBy === 'amount' ? 'ml-1' : 'block md:mt-0.5'} text-xs text-slate-500 dark:text-slate-400`}>{transaction.time.slice(0, 8)}</span>}</td>
                <td className="hidden md:table-cell md:px-4 md:py-3"><span className={`inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold ${typeClass}`}>{transactionFlowLabel(transaction)}</span></td>
                <td className="col-start-1 row-start-1 block min-w-0 text-sm font-semibold text-slate-900 dark:text-white md:table-cell md:px-4 md:py-3 md:font-normal"><span>{transaction.category}</span><span className={`ml-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium md:hidden ${typeClass}`}>{transactionFlowLabel(transaction)}</span></td>
                <td className="col-start-1 row-start-2 block min-w-0 break-words text-sm text-slate-600 dark:text-slate-300 md:table-cell md:max-w-[240px] md:px-4 md:py-3 md:truncate">{transaction.description || '-'}</td>
                <td className={`${transaction.tags?.length ? 'col-span-2 row-start-4 flex' : 'hidden'} min-w-0 flex-wrap gap-1 md:table-cell md:px-4 md:py-3`}>{transaction.tags?.map((tag, index) => <span key={index} className="mr-1 inline-flex rounded bg-indigo-100 px-2 py-0.5 text-xs text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">#{tag}</span>)}</td>
                <td className={`col-start-2 row-span-2 row-start-1 block self-start whitespace-nowrap text-right text-sm font-bold md:table-cell md:px-4 md:py-3 ${amountClass}`}>{flow === 'transfer' ? '' : flow === 'income' ? '+' : '-'}{transaction.amount.toLocaleString('vi-VN')} ₫</td>
                <td data-transaction-actions className={`${linked ? 'col-span-2 row-start-5' : menu ? 'col-span-2 row-start-5' : 'col-start-2 row-start-3'} block text-right md:table-cell md:px-4 md:py-3`}>
                  {linked ? sourceLink(transaction) : <><button type="button" aria-label={`Thao tác giao dịch: ${transaction.description || transaction.category}`} aria-expanded={menu} onClick={() => setActionMenu(menu ? null : transaction.id)} className={`${iconClass} ml-auto md:hidden`}><MoreHorizontal className="h-5 w-5" /></button><div className={`${menu ? 'flex' : 'hidden'} justify-end gap-1 md:flex md:justify-end`}><button type="button" aria-label={`Sửa giao dịch: ${transaction.description || transaction.category}`} onClick={() => handleEdit(transaction)} className={iconClass}><Edit2 className="h-4 w-4" /></button><button type="button" aria-label={`Xóa giao dịch: ${transaction.description || transaction.category}`} onClick={() => openDelete(transaction)} className={`${iconClass} text-red-500 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40`}><Trash2 className="h-4 w-4" /></button></div></>}
                </td>
              </tr>
            </Fragment>;
          })}
        </tbody>
      </table></div>
      {filteredTransactions.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-gray-600 dark:border-slate-700 dark:text-gray-300"><span>Hiển thị {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredTransactions.length)} / {filteredTransactions.length} giao dịch</span><div className="flex items-center gap-2"><button type="button" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1} className="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40 dark:border-slate-600">Trước</button><span>Trang {currentPage}/{totalPages}</span><button type="button" onClick={() => setPage(currentPage + 1)} disabled={currentPage === totalPages} className="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40 dark:border-slate-600">Sau</button></div></div>}
    </div>

    <AiActionPanel actions={['finance_explain']} title="AI giải thích thu – chi" description="Chọn dữ liệu bạn muốn gửi. AI chỉ giải thích; không tự sửa giao dịch hay thanh toán." optionLabel="Chọn phạm vi hoặc giao dịch (tối đa 20 mục)" options={[{ id: 'totals', label: 'Tổng thu/chi theo bộ lọc', value: `Tổng thu ${totalIncome} ₫; tổng chi ${totalExpense} ₫; chênh lệch ${filteredBalance} ₫; ${filteredTransactions.length} giao dịch theo bộ lọc; chuyển tiền nội bộ ${totalTransfer} ₫ không tính vào thu/chi.` }, ...filteredTransactions.slice(0, 19).map(transaction => ({ id: transaction.id, label: `${transaction.category} · ${transaction.amount.toLocaleString('vi-VN')} ₫`, value: `${transactionFlowType(transaction)}; ${transaction.amount} ₫; ${transaction.category}; ${transaction.date}${transaction.time ? ` ${transaction.time}` : ''}${transaction.description ? `; ${transaction.description.slice(0, 180)}` : ''}` }))]} />

    {showModal && <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4" onMouseDown={event => { if (event.target === event.currentTarget) closeEditor(); }}>
      <div ref={editor} role="dialog" aria-modal="true" aria-labelledby="finance-editor-title" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white shadow-2xl dark:bg-gray-800 sm:rounded-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-gray-800"><h2 id="finance-editor-title" className="text-lg font-bold text-slate-900 dark:text-white">{editingTransaction ? 'Chỉnh sửa giao dịch' : 'Thêm giao dịch'}</h2><button type="button" onClick={closeEditor} aria-label="Đóng biểu mẫu giao dịch" className={iconClass}><X className="h-5 w-5" /></button></div>
        <form onSubmit={event => void handleSubmit(event)} className="space-y-4 p-4">
          <DataFeedback mutationError={validationError || (saveError ? mutationError || saveError : null)} />
          {draftNotice && <p role="status" className="rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-700 dark:bg-indigo-950/35 dark:text-indigo-300">Đã khôi phục bản nháp chưa lưu.</p>}
          {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950/35 dark:text-emerald-300">{notice}</p>}
          <TransactionFields form={formData} onChange={changeForm} categories={categories} recent={recent} amountRef={amountInput} editing={Boolean(editingTransaction)} />
          <AiActionPanel actions={['transaction_category']} title="AI gợi ý danh mục" triggerLabel="Gợi ý danh mục bằng AI" description="Chỉ nội dung bạn nhập được gửi; danh mục chỉ áp dụng vào biểu mẫu sau khi xác nhận." textLabel="Nội dung giao dịch" initialText={formData.description} categories={categories} onApply={applyCategory} applyLabel="Áp dụng danh mục" />
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">{dirty && <button type="button" onClick={discardDraft} className="mr-auto min-h-11 px-2 text-sm font-semibold text-slate-500 hover:text-red-600 dark:text-slate-300 dark:hover:text-red-400">Bỏ nháp</button>}{!editingTransaction && <button type="button" onClick={() => void handleSubmit(undefined, true)} disabled={isSaving} className={buttonClass}>Lưu & thêm tiếp</button>}<button type="submit" disabled={isSaving} className={primaryClass}>{isSaving ? 'Đang lưu…' : editingTransaction ? 'Cập nhật' : 'Thêm giao dịch'}</button></div>
        </form>
      </div>
    </div>}

    {deleteTarget && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4" onMouseDown={event => { if (event.target === event.currentTarget) closeDelete(); }}><div ref={deleteDialog} role="alertdialog" aria-modal="true" aria-labelledby="finance-delete-title" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-800"><h2 id="finance-delete-title" className="text-lg font-bold text-slate-900 dark:text-white">Xóa giao dịch?</h2><p className="mt-2 text-sm text-slate-600 dark:text-slate-300"><strong>{deleteTarget.amount.toLocaleString('vi-VN')} ₫</strong> · {deleteTarget.description || deleteTarget.category}</p><p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Thao tác này không thể hoàn tác.</p><DataFeedback mutationError={deleteError ? mutationError || deleteError : null} /><div className="mt-4 flex justify-end gap-2"><button ref={cancelDelete} type="button" disabled={isSaving} onClick={closeDelete} className={buttonClass}>Hủy</button><button type="button" disabled={isSaving} onClick={() => void confirmDelete()} className="min-h-11 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">{isSaving ? 'Đang xóa…' : 'Xóa giao dịch'}</button></div></div></div>}
  </div>;
}
