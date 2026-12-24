import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, CheckCircle2, ListChecks, NotebookPen, Plus, Wallet, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import type { Budget, Event, Journal, Task, Transaction } from '../types';
import { getLocalDateString } from '../utils/date';
import { journalDay } from '../utils/journal';
import { continueTransactionForm, defaultTransactionCategory, emptyTransactionForm, readTransactionDraft, recentTransactionCategories, transactionCategories, transactionFormData, transactionFormDirty, transactionValidation, writeTransactionDraft, type TransactionForm } from '../utils/transactions';
import { DataFeedback } from './DataFeedback';
import { TransactionFields } from './TransactionFields';

const kinds = [
  { id: 'task', label: 'Công việc', icon: ListChecks, path: '/tasks' },
  { id: 'transaction', label: 'Giao dịch', icon: Wallet, path: '/finance' },
  { id: 'event', label: 'Sự kiện', icon: CalendarDays, path: '/calendar' },
  { id: 'journal', label: 'Nhật ký', icon: NotebookPen, path: '/journal' },
] as const;
type Kind = typeof kinds[number]['id'];
const defaultForm = () => ({ title: '', content: '', date: getLocalDateString(), start: '09:00', end: '10:00', mood: '' });

export function QuickAdd({ onClose, initialKind = 'task' }: { onClose: () => void; initialKind?: Kind }) {
  const { user } = useApp();
  const [kind, setKind] = useState<Kind>(initialKind);
  const tasks = useTableData<Task>('tasks');
  const transactions = useTableData<Transaction>('transactions', undefined, undefined, kind === 'transaction');
  const events = useTableData<Event>('events');
  const journal = useTableData<Journal>('journal', undefined, undefined, kind === 'journal');
  const { data: budgets = [] } = useTableData<Budget>('budgets');
  const transactionRows = transactions.data || [];
  const categories = transactionCategories(budgets, transactionRows);
  const freshTransaction = () => ({ ...emptyTransactionForm(categories, recentTransactionCategories(transactionRows, 'expense')), category: '' });
  const [form, setForm] = useState(defaultForm);
  const [transactionForm, setTransactionForm] = useState<TransactionForm>(() => readTransactionDraft(user?.id, 'quick') || freshTransaction());
  const [transactionBaseline, setTransactionBaseline] = useState<TransactionForm | null>(() => readTransactionDraft(user?.id, 'quick') ? null : transactionForm);
  const [draftNotice, setDraftNotice] = useState(() => Boolean(readTransactionDraft(user?.id, 'quick')));
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const modal = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const busy = useRef(false);
  const current = kinds.find(item => item.id === kind)!;
  const recent = recentTransactionCategories(transactionRows, transactionForm.type);
  const journalDayEntries = (journal.data || []).filter(entry => journalDay(entry.date) === form.date);
  const saving = kind === 'transaction' ? transactions.isSaving : kind === 'task' ? tasks.isSaving : kind === 'event' ? events.isSaving : journal.isSaving;
  const mutationError = kind === 'transaction' ? transactions.mutationError : kind === 'task' ? tasks.mutationError : kind === 'event' ? events.mutationError : journal.mutationError;
  const transactionDirty = transactionFormDirty(transactionForm, transactionBaseline);

  useEffect(() => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => { if (previousFocus.current?.isConnected && previousFocus.current !== document.body) previousFocus.current.focus(); };
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => input.current?.focus(), 0); return () => window.clearTimeout(timer); }, [kind]);
  useEffect(() => { if (kind === 'transaction') writeTransactionDraft(user?.id, 'quick', transactionDirty ? transactionForm : null); }, [kind, transactionDirty, transactionForm, user?.id]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); if (!busy.current) closeRef.current(); }
      if (event.key === 'Tab' && modal.current) {
        const elements = Array.from(modal.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary')).filter(item => item.tagName === 'SUMMARY' || !item.closest('details:not([open])'));
        if (!elements.length) return;
        const first = elements[0]; const last = elements[elements.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  const selectKind = (next: Kind) => {
    if (next === 'transaction') {
      const draft = readTransactionDraft(user?.id, 'quick');
      if (kind !== 'transaction' || !transactionDirty) {
        const fresh = draft || freshTransaction();
        setTransactionForm(fresh); setTransactionBaseline(draft ? null : fresh); setDraftNotice(Boolean(draft));
      }
    }
    setKind(next); setForm(defaultForm()); setError(''); setSuccess('');
  };
  const changeTransaction = (next: TransactionForm) => {
    if (next.type !== transactionForm.type) {
      const suggested = recentTransactionCategories(transactionRows, next.type);
      next = { ...next, category: suggested[0] || (categories.includes(next.category) ? next.category : defaultTransactionCategory(categories, suggested)) };
    }
    setTransactionForm(next); setError('');
  };
  const discardTransactionDraft = () => {
    writeTransactionDraft(user?.id, 'quick', null);
    const fresh = freshTransaction();
    setTransactionForm(fresh); setTransactionBaseline(fresh); setDraftNotice(false); setError(''); input.current?.focus();
  };
  const submit = async (event?: FormEvent, again = false) => {
    event?.preventDefault(); if (saving || busy.current) return; setError(''); setSuccess(''); busy.current = true;
    let saved = false;
    if (kind === 'task') {
      if (!form.title.trim()) { setError('Vui lòng nhập tên công việc.'); busy.current = false; return; }
      saved = await tasks.addRecord({ title: form.title.trim(), description: '', priority: 'medium', status: 'todo', completed: false, dueDate: form.date || null, category: 'Công việc', subtasks: [], createdAt: new Date().toISOString() });
    } else if (kind === 'transaction') {
      const validation = transactionValidation(transactionForm);
      if (validation) { setError(validation); busy.current = false; if (validation.startsWith('Số tiền')) input.current?.focus(); return; }
      const data = transactionFormData(transactionForm, defaultTransactionCategory(categories, recent));
      try { saved = await transactions.addRecord({ ...data, description: data.description.trim() }); } catch { saved = false; }
      if (!saved) setError('Không thể lưu giao dịch. Dữ liệu đã nhập vẫn được giữ; vui lòng thử lại.');
      if (saved) {
        writeTransactionDraft(user?.id, 'quick', null); setDraftNotice(false);
        if (again) { const next = continueTransactionForm(transactionForm); setTransactionForm(next); setTransactionBaseline(next); setSuccess('Đã thêm giao dịch.'); window.setTimeout(() => input.current?.focus(), 0); }
        else { const next = continueTransactionForm(transactionForm); setTransactionForm(next); setTransactionBaseline(next); busy.current = false; onClose(); return; }
      }
    } else if (kind === 'event') {
      if (!form.title.trim()) { setError('Vui lòng nhập tên sự kiện.'); busy.current = false; return; }
      if (form.end <= form.start) { setError('Giờ kết thúc phải sau giờ bắt đầu.'); busy.current = false; return; }
      saved = await events.addRecord({ title: form.title.trim(), description: '', startDate: `${form.date}T${form.start}`, endDate: `${form.date}T${form.end}`, color: '#6366f1', recurring: null });
    } else {
      if (!form.content.trim()) { setError('Vui lòng nhập nội dung nhật ký.'); busy.current = false; return; }
      if (!form.date) { setError('Vui lòng chọn ngày nhật ký.'); busy.current = false; return; }
      saved = await journal.addRecord({ date: form.date, content: form.content.trim(), mood: form.mood ? Number(form.mood) : null, locked: true, attachments: [] });
    }
    busy.current = false;
    if (saved && kind !== 'transaction') { setSuccess(`Đã thêm ${current.label.toLocaleLowerCase('vi')}.`); setForm(defaultForm()); }
  };

  return <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={modal} role="dialog" aria-modal="true" aria-labelledby="quick-add-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-gray-800 sm:rounded-2xl">
      <div className="mb-4 flex items-center justify-between gap-3"><div><h2 id="quick-add-title" className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white"><Plus className="h-5 w-5 text-indigo-500" /> Thêm nhanh</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Tạo ở bất kỳ trang nào mà không mất vị trí hiện tại.</p></div><button type="button" onClick={onClose} aria-label="Đóng Thêm nhanh" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"><X className="h-5 w-5" /></button></div>
      <div className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900" aria-label="Loại mục cần thêm">{kinds.map(item => { const Icon = item.icon; return <button key={item.id} type="button" aria-pressed={kind === item.id} onClick={() => selectKind(item.id)} className={`flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-semibold sm:text-xs ${kind === item.id ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300' : 'text-slate-600 hover:text-indigo-600 dark:text-slate-300'}`}><Icon className="h-4 w-4" />{item.label}</button>; })}</div>
      <form onSubmit={event => void submit(event)} className="space-y-3">
        <DataFeedback mutationError={mutationError || error} />
        {success && <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/35 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" />{success} <Link to={current.path} onClick={onClose} className="ml-auto font-semibold underline">Xem trang</Link></p>}
        {kind === 'transaction' ? <>
          {draftNotice && <p role="status" className="rounded-lg bg-indigo-50 p-2 text-xs text-indigo-700 dark:bg-indigo-950/35 dark:text-indigo-300">Đã khôi phục bản nháp giao dịch chưa lưu.</p>}
          <TransactionFields form={transactionForm} onChange={changeTransaction} categories={categories} recent={recent} amountRef={input} amountLabel="Số tiền (₫)" categoryLabel="Danh mục" />
        </> : kind === 'journal' ? <label className="block text-sm text-slate-700 dark:text-slate-200">Tâm trạng<select value={form.mood} onChange={event => setForm({ ...form, mood: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-700 dark:text-white"><option value="">Chưa chọn</option>{['Rất buồn', 'Buồn', 'Bình thường', 'Vui', 'Rất vui'].map((label, index) => <option key={label} value={index + 1}>{label}</option>)}</select></label> : <label className="block text-sm text-slate-700 dark:text-slate-200">{kind === 'event' ? 'Tên sự kiện' : 'Tên công việc'}<input ref={input} type="text" required value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-700 dark:text-white" /></label>}
        {kind === 'journal' && <label className="block text-sm text-slate-700 dark:text-slate-200">Nội dung nhật ký<textarea rows={4} required value={form.content} onChange={event => setForm({ ...form, content: event.target.value })} className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-700 dark:text-white" /></label>}
        {kind !== 'transaction' && <label className="block text-sm text-slate-700 dark:text-slate-200">{kind === 'task' ? 'Hạn (tùy chọn)' : 'Ngày'}<input type="date" required={kind !== 'task'} value={form.date} onChange={event => setForm({ ...form, date: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-700 dark:text-white" /></label>}
        {kind === 'event' && <div className="grid grid-cols-2 gap-3"><label className="text-sm text-slate-700 dark:text-slate-200">Bắt đầu<input type="time" required value={form.start} onChange={event => { const start = event.target.value; const [hour, minute] = start.split(':').map(Number); const end = Number.isInteger(hour) && Number.isInteger(minute) ? `${String(Math.min(hour + 1, 23)).padStart(2, '0')}:${hour >= 23 ? '59' : String(minute).padStart(2, '0')}` : form.end; setForm({ ...form, start, end }); }} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-700 dark:text-white" /></label><label className="text-sm text-slate-700 dark:text-slate-200">Kết thúc<input type="time" required value={form.end} onChange={event => setForm({ ...form, end: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-700 dark:text-white" /></label></div>}
        {kind === 'journal' && journalDayEntries.length > 0 && <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/35 dark:text-indigo-200"><p className="font-semibold">Đã có {journalDayEntries.length} bài trong ngày này. Bạn vẫn có thể thêm bài mới.</p><div className="mt-1 flex flex-wrap gap-2">{journalDayEntries.slice(0, 3).map((entry, index) => <Link key={entry.id} to={`/journal?entry=${encodeURIComponent(entry.id)}`} onClick={onClose} className="font-semibold underline">Mở bài {index + 1}</Link>)}<Link to={`/journal?date=${encodeURIComponent(form.date)}`} onClick={onClose} className="font-semibold underline">Xem các bài trong ngày</Link></div></div>}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1"><Link to={current.path} onClick={onClose} className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">Mở trang {current.label.toLocaleLowerCase('vi')}</Link><div className="ml-auto flex flex-wrap items-center gap-2">{kind === 'transaction' && transactionDirty && <button type="button" onClick={discardTransactionDraft} className="min-h-11 px-2 text-sm font-semibold text-slate-500 hover:text-red-600 dark:text-slate-300 dark:hover:text-red-400">Bỏ nháp</button>}{kind === 'transaction' && <button type="button" onClick={() => void submit(undefined, true)} disabled={saving || !user?.id} className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">Lưu & thêm tiếp</button>}<button type="submit" disabled={saving || !user?.id} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"><Plus className="h-4 w-4" />{saving ? 'Đang lưu…' : `Thêm ${current.label.toLocaleLowerCase('vi')}`}</button></div></div>
      </form>
    </div>
  </div>;
}
