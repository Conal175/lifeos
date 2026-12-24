import { useState } from 'react';
import { X } from 'lucide-react';
import type { Investment } from '../types';
import { INVESTMENT_TYPES, investmentMaturityDate, investmentTermFields, investmentTypeLabel, investmentValidation, isInterestInvestment, type InvestmentType } from '../../shared/investments';
import { getLocalDateString } from '../utils/date';
import { DataFeedback } from './DataFeedback';

export const investmentTypeInfo: Record<string, { emoji: string; color: string }> = {
  stock: { emoji: '📈', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' },
  crypto: { emoji: '🪙', color: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' },
  gold: { emoji: '🥇', color: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' },
  bond: { emoji: '📜', color: 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400' },
  fund: { emoji: '🏦', color: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400' },
  deposit: { emoji: '🏦', color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' },
  bank_interest: { emoji: '💵', color: 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400' },
  other: { emoji: '📦', color: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-400' },
};
export const getInvestmentTypeInfo = (type: string) => investmentTypeInfo[type] || investmentTypeInfo.other;
export const investmentNumber = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 8 });
export const investmentMoney = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

const inputClass = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white';
const labelClass = 'mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300';
const number = (value: string): number | undefined => value.trim() === '' ? undefined : Number(value);
const text = (value: number | null | undefined): string => value === null || value === undefined ? '' : String(value);

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={event => { if (event.target === event.currentTarget) onClose(); }} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}><div role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl dark:bg-gray-800"><div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white p-4 dark:border-gray-700 dark:bg-gray-800"><h2 className="text-lg font-semibold text-gray-900 dark:text-white">{title}</h2><button type="button" onClick={onClose} aria-label="Đóng biểu mẫu đầu tư" className="rounded-lg p-2 hover:bg-gray-100 dark:hover:bg-gray-700"><X className="h-5 w-5" /></button></div>{children}</div></div>;
}

interface FormProps { investment?: Investment | null; isSaving: boolean; mutationError?: unknown; onClose: () => void; onSave: (data: Record<string, unknown>) => Promise<boolean> }

export function InvestmentForm({ investment, isSaving, mutationError, onClose, onSave }: FormProps) {
  const [form, setForm] = useState({ name: investment?.name || '', type: (investment?.type || 'stock') as InvestmentType, quantity: text(investment?.quantity), avgPrice: text(investment?.avgPrice), currentPrice: text(investment?.currentPrice), principal: text(investment?.principal ?? (investment && isInterestInvestment(investment.type) ? investment.avgPrice : undefined)), annualRate: text(investment?.annualRate), startDate: investment?.startDate || '', maturityDate: investment?.maturityDate || '', termMonths: text(investment?.termMonths), interestReceived: text(investment?.interestReceived), institution: investment?.institution || '' });
  const [validationError, setValidationError] = useState('');
  const interest = isInterestInvestment(form.type);
  const set = (key: keyof typeof form, value: string) => setForm(previous => ({ ...previous, [key]: value }));
  const changeType = (type: InvestmentType) => {
    setForm(previous => {
      const wasInterest = isInterestInvestment(previous.type); const nextInterest = isInterestInvestment(type);
      return { ...previous, type, ...(!wasInterest && nextInterest ? { principal: '', annualRate: '', startDate: type === 'deposit' ? getLocalDateString() : '', maturityDate: '', termMonths: '', interestReceived: '', institution: '' } : {}), ...(wasInterest && !nextInterest ? { quantity: '', avgPrice: '', currentPrice: '' } : {}), ...(nextInterest && type === 'deposit' && !previous.startDate ? { startDate: getLocalDateString() } : {}) };
    });
    setValidationError('');
  };
  const changeTerm = (value: string) => setForm(previous => ({ ...previous, termMonths: value, ...(value && investmentMaturityDate(previous.startDate, number(value)) ? { maturityDate: investmentMaturityDate(previous.startDate, number(value))! } : {}) }));
  const changeStart = (value: string) => setForm(previous => ({ ...previous, startDate: value, ...(previous.termMonths && investmentMaturityDate(value, number(previous.termMonths)) ? { maturityDate: investmentMaturityDate(value, number(previous.termMonths))! } : {}) }));
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) { setValidationError('Nhập tên tài sản.'); return; }
    if (!interest && (number(form.quantity) === undefined || number(form.quantity)! < 0 || (!investment && number(form.quantity) === 0))) { setValidationError('Số lượng phải lớn hơn 0.'); return; }
    if (!interest && (number(form.avgPrice) === undefined || number(form.currentPrice) === undefined)) { setValidationError('Nhập giá vốn và giá hiện tại.'); return; }
    const values = interest ? { type: form.type, principal: number(form.principal) ?? 0, annualRate: number(form.annualRate), startDate: form.startDate || null, maturityDate: form.maturityDate || null, termMonths: number(form.termMonths), interestReceived: number(form.interestReceived) ?? 0, institution: form.institution.trim() } : { type: form.type, quantity: number(form.quantity), avgPrice: number(form.avgPrice), currentPrice: number(form.currentPrice) };
    const issue = investmentValidation(values); if (issue) { setValidationError(issue); return; }
    setValidationError('');
    const cleared = !interest && investment && isInterestInvestment(investment.type) ? { principal: null, annualRate: null, startDate: null, maturityDate: null, termMonths: null, interestReceived: null, institution: null } : {};
    const data = interest ? investmentTermFields(values) : values;
    if (await onSave({ name: form.name.trim(), type: form.type, ...data, ...cleared })) onClose();
  };

  return <Modal title={investment ? '✏️ Chỉnh sửa tài sản' : '➕ Thêm tài sản mới'} onClose={onClose}><form onSubmit={submit} className="space-y-4 p-4">
    <DataFeedback mutationError={mutationError || validationError} />
    <div><label htmlFor="investment-name" className={labelClass}>Tên tài sản</label><input id="investment-name" autoFocus value={form.name} onChange={event => set('name', event.target.value)} placeholder={interest ? 'VD: Sổ tiết kiệm 6 tháng, Lãi tài khoản' : 'VD: VNM, BTC, Vàng SJC...'} className={inputClass} maxLength={160} required /></div>
    <fieldset><legend className={labelClass}>Loại tài sản</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{INVESTMENT_TYPES.map(type => <button key={type} type="button" aria-pressed={form.type === type} onClick={() => changeType(type)} className={`rounded-xl border-2 p-2 transition-all ${form.type === type ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/30' : 'border-gray-200 hover:border-gray-300 dark:border-gray-600'}`}><span className="mb-1 block text-xl" aria-hidden="true">{getInvestmentTypeInfo(type).emoji}</span><span className="text-xs font-medium text-gray-700 dark:text-gray-300">{investmentTypeLabel(type)}</span></button>)}</div></fieldset>
    {interest ? <>
      <div><label htmlFor="investment-institution" className={labelClass}>Ngân hàng / tổ chức (không bắt buộc)</label><input id="investment-institution" value={form.institution} onChange={event => set('institution', event.target.value)} placeholder="VD: Vietcombank, BIDV..." maxLength={160} className={inputClass} /></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div><label htmlFor="investment-principal" className={labelClass}>{form.type === 'deposit' ? 'Tiền gửi (₫) *' : 'Tiền gửi / gốc (₫)'}</label><input id="investment-principal" type="number" inputMode="decimal" min="0" step="0.01" value={form.principal} onChange={event => set('principal', event.target.value)} placeholder="VD: 100000000" required={form.type === 'deposit'} className={inputClass} /></div><div><label htmlFor="investment-rate" className={labelClass}>{form.type === 'deposit' ? 'Lãi suất năm (%) *' : 'Lãi suất năm (%)'}</label><input id="investment-rate" type="number" inputMode="decimal" min="0" max="100" step="0.001" value={form.annualRate} onChange={event => set('annualRate', event.target.value)} placeholder="VD: 5.5" required={form.type === 'deposit'} className={inputClass} /></div></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div><label htmlFor="investment-start" className={labelClass}>{form.type === 'deposit' ? 'Ngày gửi *' : 'Ngày bắt đầu tính lãi'}</label><input id="investment-start" type="date" value={form.startDate} onChange={event => changeStart(event.target.value)} required={form.type === 'deposit'} className={inputClass} /></div><div><label htmlFor="investment-term" className={labelClass}>Kỳ hạn (tháng, tùy chọn)</label><input id="investment-term" type="number" min="1" max="120" step="1" value={form.termMonths} onChange={event => changeTerm(event.target.value)} placeholder="VD: 6" className={inputClass} /></div></div>
      <div><label htmlFor="investment-maturity" className={labelClass}>{form.type === 'deposit' ? 'Ngày đáo hạn *' : 'Ngày đáo hạn (nếu có)'}</label><input id="investment-maturity" type="date" value={form.maturityDate} onChange={event => setForm(previous => ({ ...previous, maturityDate: event.target.value, termMonths: '' }))} required={form.type === 'deposit'} className={inputClass} /><p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Chọn kỳ hạn để tự điền ngày đáo hạn, hoặc nhập ngày trực tiếp.</p></div>
      <div><label htmlFor="investment-received" className={labelClass}>Lãi đã nhận (tổng cộng, ₫)</label><input id="investment-received" type="number" inputMode="decimal" min="0" step="0.01" value={form.interestReceived} onChange={event => set('interestReceived', event.target.value)} placeholder="0" className={inputClass} /><p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Chỉ nhập số tiền thực nhận; lãi ước tính không tự cộng vào giá trị. Nếu chỉ theo dõi lãi, có thể để tiền gửi bằng 0. Để phản ánh dòng tiền, ghi giao dịch Thu riêng trong Tài chính.</p></div>
    </> : <>
      <div><label htmlFor="investment-quantity" className={labelClass}>Số lượng</label><input id="investment-quantity" type="number" inputMode="decimal" min={investment ? '0' : '0.00000001'} max="999999999999" step="any" value={form.quantity} onChange={event => set('quantity', event.target.value)} placeholder="VD: 100" className={inputClass} required /></div>
      <div className="grid grid-cols-2 gap-3"><div><label htmlFor="investment-buy" className={labelClass}>Giá mua trung bình</label><input id="investment-buy" type="number" inputMode="decimal" min="0" step="any" value={form.avgPrice} onChange={event => set('avgPrice', event.target.value)} placeholder="VD: 50000" className={inputClass} required /></div><div><label htmlFor="investment-current" className={labelClass}>Giá hiện tại</label><input id="investment-current" type="number" inputMode="decimal" min="0" step="any" value={form.currentPrice} onChange={event => set('currentPrice', event.target.value)} placeholder="VD: 55000" className={inputClass} required /></div></div>
    </>}
    <div className="flex gap-3 pt-2"><button type="button" onClick={onClose} className="flex-1 rounded-lg border px-4 py-2 font-medium hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700">Hủy</button><button type="submit" disabled={isSaving} className="flex-1 rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50">{investment ? 'Cập nhật' : 'Thêm mới'}</button></div>
  </form></Modal>;
}

export function InterestReceivedForm({ investment, isSaving, mutationError, onClose, onSave }: { investment: Investment; isSaving: boolean; mutationError?: unknown; onClose: () => void; onSave: (amount: number) => Promise<boolean> }) {
  const [amount, setAmount] = useState(text(investment.interestReceived ?? 0));
  const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); const value = number(amount);
    if (value === undefined) { setError('Nhập tổng lãi đã nhận (0 nếu chưa nhận).'); return; }
    const issue = investmentValidation({ ...investment, principal: investment.principal ?? investment.avgPrice, interestReceived: value }); if (issue) { setError(issue); return; }
    setError(''); if (await onSave(value)) onClose();
  };
  return <Modal title={`Ghi lãi đã nhận: ${investment.name}`} onClose={onClose}><form onSubmit={submit} className="space-y-4 p-4"><DataFeedback mutationError={mutationError || error} /><p className="text-sm text-gray-600 dark:text-gray-300">Nhập tổng lãi thực nhận đến nay, không phải số tiền của một kỳ. Thao tác này không tự tạo giao dịch thu.</p><div><label htmlFor="investment-interest-total" className={labelClass}>Tổng lãi đã nhận (₫)</label><input id="investment-interest-total" autoFocus type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} className={inputClass} required /></div><div className="flex gap-3"><button type="button" onClick={onClose} className="flex-1 rounded-lg border px-4 py-2 dark:border-gray-600">Hủy</button><button type="submit" disabled={isSaving} className="flex-1 rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">Lưu lãi đã nhận</button></div></form></Modal>;
}
