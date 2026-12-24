import { useId, type Ref } from 'react';
import type { TransactionType } from '../types';
import { formatTransactionAmountInput, transactionTypeFormLabels, type TransactionForm } from '../utils/transactions';

interface TransactionFieldsProps {
  form: TransactionForm;
  onChange: (form: TransactionForm) => void;
  categories: string[];
  recent: string[];
  amountRef?: Ref<HTMLInputElement>;
  editing?: boolean;
  showTags?: boolean;
  categoryLabel?: string;
  amountLabel?: string;
}

const field = 'mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 dark:border-slate-600 dark:bg-slate-700 dark:text-white dark:focus:ring-indigo-800';
const label = 'block text-sm font-medium text-slate-700 dark:text-slate-200';

export function TransactionFields({ form, onChange, categories, recent, amountRef, editing = false, showTags = true, categoryLabel = 'Danh mục giao dịch', amountLabel = 'Số tiền' }: TransactionFieldsProps) {
  const hintId = useId();
  const options = Array.from(new Set([...(form.category && !categories.includes(form.category) ? [form.category] : []), ...recent.filter(category => categories.includes(category)), ...categories]));
  const update = (patch: Partial<TransactionForm>) => onChange({ ...form, ...patch });
  const typeClass = (type: TransactionType) => type === 'income' ? 'bg-emerald-600 text-white' : type === 'transfer' ? 'bg-blue-600 text-white' : 'bg-red-600 text-white';
  return <div className="space-y-4">
    <div>
      <label className={label}>Số tiền (₫) *<input ref={amountRef} type="text" inputMode="decimal" autoComplete="off" aria-label={amountLabel} aria-describedby={hintId} required value={form.amount} onChange={event => update({ amount: event.target.value })} onBlur={() => { if (form.amount) update({ amount: formatTransactionAmountInput(form.amount) }); }} placeholder="Số tiền *" className={`${field} text-lg font-semibold`} /></label>
      <p id={hintId} className="mt-1 text-xs text-slate-500 dark:text-slate-400">Ví dụ: 50.000 hoặc 50000; phần lẻ: 50.000,50 (tối đa 2 chữ số).</p>
    </div>
    <div role="group" aria-label="Loại giao dịch" className="grid grid-cols-3 gap-2">{(['income', 'expense', 'transfer'] as const).map(type => <button key={type} type="button" aria-pressed={form.type === type} onClick={() => { if (type !== form.type) update({ type }); }} className={`min-h-11 rounded-xl px-2 py-2 text-sm font-semibold transition-colors ${form.type === type ? typeClass(type) : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600'}`}>{transactionTypeFormLabels[type]}</button>)}</div>
    {form.type === 'transfer' && <p className="-mt-2 text-xs text-blue-700 dark:text-blue-300">Chuyển nội bộ; không tính vào thu/chi.</p>}
    <div>
      <label className={label}>Danh mục<select aria-label={categoryLabel} value={form.category || options[0] || 'Chưa phân loại'} onChange={event => update({ category: event.target.value })} className={field}>{options.map(category => <option key={category} value={category}>{category}</option>)}</select></label>
      {recent.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Danh mục gần đây"><span className="mr-1 text-xs text-slate-500 dark:text-slate-400">Gần đây:</span>{recent.map(category => <button key={category} type="button" aria-pressed={form.category === category} onClick={() => update({ category })} className={`min-h-8 rounded-full border px-2.5 py-1 text-xs font-medium ${form.category === category ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300' : 'border-slate-200 text-slate-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-600 dark:text-slate-300 dark:hover:text-indigo-300'}`}>{category}</button>)}</div>}
    </div>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className={label}>Ngày<input type="date" aria-label="Ngày giao dịch" required value={form.date} onChange={event => update({ date: event.target.value })} className={field} /></label>
      <label className={label}>Giờ (Việt Nam)<input type="time" step="1" aria-label="Giờ giao dịch" required={!editing} value={form.time} onChange={event => update({ time: event.target.value })} className={field} /></label>
    </div>
    <label className={label}>Mô tả (tùy chọn)<textarea rows={2} aria-label="Mô tả giao dịch" value={form.description} onChange={event => update({ description: event.target.value })} placeholder="Mô tả..." className={`${field} resize-y`} /></label>
    {showTags && <details className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700"><summary className="cursor-pointer text-sm font-medium text-indigo-600 dark:text-indigo-400">Thẻ (tùy chọn)</summary><label className="mt-2 block text-sm text-slate-700 dark:text-slate-200">Thẻ, phân cách bằng dấu phẩy<input type="text" aria-label="Thẻ giao dịch" value={form.tags} onChange={event => update({ tags: event.target.value })} placeholder="Tags (phẩy cách nhau)..." className={field} /></label></details>}
  </div>;
}
