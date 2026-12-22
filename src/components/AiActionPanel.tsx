import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronDown, ChevronUp, Loader2, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { requestAiAction } from '../lib/ai';
import { AI_ACTION_LABELS, type AiAction, type AiActionRequest, type AiActionResult, type AiFact, type AiHabitSuggestion, type AiPriority, type AiSlot, type AiTaskSuggestion } from '../../shared/ai-actions';
import type { Event, Task } from '../types';
import { getLocalDateString } from '../utils/date';
import { aiRecordId, calculateFinanceScenarios, describeScenario, findCalendarConflicts, getAvailableAiSlots, minutesOf, type FinanceScenarioInput } from '../utils/ai-planning';

export interface AiOption { id: string; label: string; value: string; text?: string; actions?: AiAction[]; locked?: boolean; scenario?: FinanceScenarioInput }
export interface AiApplySelection { action: AiAction; sourceId?: string; tasks?: AiTaskSuggestion[]; steps?: string[]; milestones?: string[]; habits?: AiHabitSuggestion[]; slots?: AiSlot[]; categories?: string[] }
interface Props {
  actions: AiAction[];
  title?: string;
  description?: string;
  triggerLabel?: string;
  options?: AiOption[];
  optionLabel?: string;
  textLabel?: string;
  textPlaceholder?: string;
  initialText?: string;
  openToken?: number;
  sourceKey?: string;
  categories?: string[];
  calendar?: { events: Event[]; tasks: Task[]; title?: string };
  scenarioKind?: FinanceScenarioInput['kind'];
  locked?: boolean;
  onApply?: (selection: AiApplySelection) => Promise<string | void>;
  applyLabel?: string;
  secondaryLink?: { to: string; label: string };
}

const textActions: AiAction[] = ['note_summary', 'note_tasks', 'task_breakdown', 'finance_explain', 'transaction_category', 'finance_scenario', 'investment_explain', 'goal_plan', 'habit_plan', 'weekly_plan', 'progress_reflect', 'journal_reflect'];
const sourceActions: AiAction[] = ['note_summary', 'note_tasks', 'task_breakdown', 'goal_plan'];
const singleActions: AiAction[] = ['note_summary', 'note_tasks', 'task_breakdown', 'goal_plan', 'finance_scenario'];
const mutationActions: AiAction[] = ['note_tasks', 'task_breakdown', 'calendar_suggest', 'transaction_category', 'goal_plan', 'habit_plan'];
const hasTextSelection = (action: AiAction) => action === 'note_summary' || action === 'note_tasks' || action === 'journal_reflect';
const itemKey = (type: string, index: number) => `${type}:${index}`;
const resultKeys = (result: AiActionResult | null, action: AiAction) => result ? [ ...(result.tasks || []).map((_, index) => itemKey('tasks', index)), ...(result.steps || []).map((_, index) => itemKey('steps', index)), ...(result.milestones || []).map((_, index) => itemKey('milestones', index)), ...(action === 'habit_plan' ? result.habits || [] : []).map((_, index) => itemKey('habits', index)), ...(result.slots || []).map((_, index) => itemKey('slots', index)), ...(result.categories || []).map((_, index) => itemKey('categories', index)) ] : [];
const priorityLabels: Record<AiPriority, string> = { low: 'Thấp', medium: 'Trung bình', high: 'Cao', urgent: 'Khẩn cấp' };

export function AiActionPanel({ actions, title = 'Hỏi AI', description = 'Chỉ dữ liệu bạn chọn ở đây được gửi tới Gemini. Không lưu lịch sử chat; AI không tự ghi dữ liệu.', triggerLabel = 'Hỏi AI', options = [], optionLabel = 'Chọn dữ liệu được gửi', textLabel = 'Nội dung bạn muốn gửi', textPlaceholder = 'Nhập hoặc dán nội dung…', initialText, openToken = 0, sourceKey, categories = [], calendar, scenarioKind = 'savings', locked = false, onApply, applyLabel = 'Xác nhận & lưu', secondaryLink }: Props) {
  const { user } = useApp();
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<AiAction>(actions[0]);
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState(initialText || '');
  const [instruction, setInstruction] = useState('');
  const [date, setDate] = useState(getLocalDateString());
  const [duration, setDuration] = useState(60);
  const [includeFree, setIncludeFree] = useState(false);
  const [kind, setKind] = useState<FinanceScenarioInput['kind']>(scenarioKind);
  const [remaining, setRemaining] = useState('');
  const [monthly, setMonthly] = useState('');
  const [deadline, setDeadline] = useState('');
  const [draft, setDraft] = useState<AiActionResult | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [applied, setApplied] = useState(false);
  const [optionSearch, setOptionSearch] = useState('');
  const textarea = useRef<HTMLTextAreaElement>(null);
  const busy = useRef(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (openToken > 0) { setOpen(true); setText(initialText || ''); setDraft(null); setChecked(new Set()); setApplied(false); setError(''); setNotice(''); }
  }, [openToken]);
  useEffect(() => { if (initialText !== undefined && !openToken) setText(initialText); }, [initialText, openToken]);

  const visibleOptions = useMemo(() => options.filter(option => !option.locked && (!option.actions || option.actions.includes(action))), [options, action]);
  const selectedOptions = visibleOptions.filter(option => selected.includes(option.id));
  const selectedOption = selectedOptions[0];
  const scenarios = action === 'finance_scenario' && remaining !== '' && monthly !== '' ? calculateFinanceScenarios({ kind, remaining: Number(remaining), monthly: Number(monthly), deadline: deadline || undefined }) : [];

  const resetResult = () => { setDraft(null); setChecked(new Set()); setApplied(false); setNotice(''); setError(''); };
  const changeAction = (next: AiAction) => { setAction(next); setSelected([]); setText(initialText || ''); setInstruction(''); setIncludeFree(false); setRemaining(''); setMonthly(''); setDeadline(''); setOptionSearch(''); resetResult(); };
  const toggleOption = (option: AiOption) => {
    const wasSelected = selected.includes(option.id);
    const next = singleActions.includes(action) ? wasSelected ? [] : [option.id] : wasSelected ? selected.filter(id => id !== option.id) : [...selected, option.id];
    if (next.length > 20) { setNotice('Chỉ chọn tối đa 20 mục dữ liệu trong một yêu cầu.'); return; }
    setSelected(next); resetResult();
    if (sourceActions.includes(action)) setText(wasSelected ? '' : option.text || option.value);
    if (action === 'finance_scenario' && option.scenario) {
      if (wasSelected) { setRemaining(''); setDeadline(''); setKind(scenarioKind); }
      else { setKind(option.scenario.kind); setRemaining(String(option.scenario.remaining)); setDeadline(option.scenario.deadline || ''); }
    }
  };
  const selectText = () => {
    const field = textarea.current;
    if (!field || field.selectionStart === field.selectionEnd) { setNotice('Hãy bôi đen một đoạn trong ô nội dung trước.'); return; }
    setText(field.value.slice(field.selectionStart, field.selectionEnd)); setNotice('Đã giữ lại đoạn bạn bôi đen.'); resetResult();
  };

  const send = async () => {
    if (busy.current) return;
    setError(''); setNotice(''); setApplied(false);
    if (locked) { setError('Nhật ký khóa không được gửi cho AI.'); return; }
    if (text.length > 4000) { setError('Nội dung quá 4.000 ký tự. Hãy bôi đen hoặc nhập đoạn ngắn hơn.'); return; }
    if (action === 'calendar_suggest' && (!date || !Number.isInteger(duration) || duration < 15 || duration > 240)) { setError('Chọn ngày và thời lượng từ 15 đến 240 phút.'); return; }
    const data: AiFact[] = selectedOptions.filter(option => !sourceActions.includes(action) || !text.trim() || ((action === 'task_breakdown' || action === 'goal_plan') && option.value !== option.text)).map(option => ({ label: option.label, value: option.value }));
    if (action === 'finance_scenario') {
      if (!scenarios.length) { setError('Nhập số còn lại và số tiền mỗi tháng hợp lệ để ứng dụng tính kịch bản.'); return; }
      data.push({ label: 'Dữ liệu kịch bản', value: `${kind === 'debt' ? 'Trả nợ' : 'Tiết kiệm'}; còn ${remaining} ₫; ${monthly} ₫/tháng${deadline ? `; hạn ${deadline}` : ''}.` });
      for (const scenario of scenarios) data.push({ label: `Kịch bản: ${scenario.label}`, value: describeScenario(scenario, kind) });
    }
    if (action === 'calendar_suggest' && calendar && includeFree) {
      const available = getAvailableAiSlots(calendar.events, calendar.tasks, date, duration);
      data.push({ label: 'Khung giờ trống đã tính trong ứng dụng', value: available.length ? available.map(slot => `${slot.date} ${slot.start}-${slot.end}`).join('; ') : 'Không có khung giờ trống phù hợp.' });
    }
    const request: AiActionRequest = { action, ...(text.trim() ? { text: text.trim() } : {}), ...(instruction.trim() ? { instruction: instruction.trim() } : {}), ...(data.length ? { data } : {}), ...(action === 'transaction_category' && categories.length ? { categories } : {}), ...(action === 'calendar_suggest' ? { date, durationMinutes: duration } : {}), ...(action === 'journal_reflect' ? { locked } : {}) };
    if (['note_summary', 'note_tasks', 'transaction_category', 'journal_reflect'].includes(action) && !text.trim()) { setError(action === 'journal_reflect' ? 'Hãy chọn hoặc dán đoạn nhật ký muốn gửi; nhật ký khóa không được gửi.' : 'Vui lòng chọn dữ liệu hoặc nhập nội dung trước.'); return; }
    if (action === 'dashboard_summary' && !data.length) { setError('Hãy chọn ít nhất một phạm vi dữ liệu để tóm tắt.'); return; }
    if (['task_breakdown', 'goal_plan', 'finance_explain', 'investment_explain', 'habit_plan', 'weekly_plan', 'progress_reflect'].includes(action) && !text.trim() && !data.length) { setError('Hãy chọn dữ liệu hoặc nhập nội dung bạn muốn AI xử lý.'); return; }
    busy.current = true; setPending(true); resetResult();
    try {
      const result = await requestAiAction(request, user?.settings?.ai);
      if (action === 'calendar_suggest' && calendar) {
        const available = getAvailableAiSlots(calendar.events, calendar.tasks, date, duration);
        const aiSlots = (result.slots || []).filter(slot => slot.date === date && minutesOf(slot.start) >= 7 * 60 && minutesOf(slot.end) <= 23 * 60 && minutesOf(slot.end) - minutesOf(slot.start) === duration && !findCalendarConflicts(calendar.events, calendar.tasks, slot).length);
        const unique: AiSlot[] = [];
        for (const slot of aiSlots) if (unique.length < 8 && !unique.some(item => item.date === slot.date && item.start < slot.end && item.end > slot.start)) unique.push(slot);
        const aiUniqueCount = unique.length;
        for (const slot of available) if (unique.length < 8 && !unique.some(item => item.date === slot.date && item.start < slot.end && item.end > slot.start)) unique.push({ ...slot, title: selectedOption?.label || calendar.title || 'Thời gian tập trung' });
        if ((result.slots?.length || 0) > aiUniqueCount) setNotice('Ứng dụng đã loại khung giờ trùng hoặc không đúng thời lượng.');
        if (!available.length) setNotice('Không có khung giờ trống phù hợp trong ngày này.');
        result.slots = unique.map(slot => ({ ...slot, title: slot.title || selectedOption?.label || calendar.title || 'Thời gian tập trung' }));
      }
      setDraft(result); setChecked(new Set(['note_tasks', 'task_breakdown', 'goal_plan', 'habit_plan', 'transaction_category'].includes(action) ? resultKeys(result, action).slice(0, action === 'transaction_category' ? 1 : undefined) : []));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể hỏi AI. Vui lòng thử lại.'); }
    finally { busy.current = false; setPending(false); }
  };

  const toggleItem = (key: string) => {
    setChecked(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else { if (action === 'transaction_category') next.clear(); next.add(key); } return next; });
    setApplied(false);
  };
  const keys = resultKeys(draft, action);
  const selectedCount = keys.filter(key => checked.has(key)).length;
  const update = (type: keyof AiActionResult, index: number, value: unknown) => {
    setDraft(previous => { if (!previous) return previous; const values = [...(previous[type] as unknown[] || [])]; values[index] = value; return { ...previous, [type]: values }; });
    setApplied(false);
  };
  const selectedValues = <T,>(values: T[] | undefined, type: string): T[] => (values || []).filter((_, index) => checked.has(itemKey(type, index)));
  const selectedSlots = selectedValues(draft?.slots, 'slots');
  const slotErrors = calendar ? selectedSlots.flatMap((slot, index) => {
    const conflicts = findCalendarConflicts(calendar.events, calendar.tasks, slot);
    const overlap = selectedSlots.some((other, otherIndex) => otherIndex !== index && other.date === slot.date && slot.start < other.end && slot.end > other.start);
    return [...conflicts.map(conflict => `${slot.start}–${slot.end}: trùng ${conflict.title}.`), ...(overlap ? [`${slot.start}–${slot.end}: trùng một khung giờ khác bạn chọn.`] : [])];
  }) : [];
  const apply = async () => {
    if (!onApply || !selectedCount || savingRef.current || slotErrors.length) return;
    const selection: AiApplySelection = { action, ...(selectedOption ? { sourceId: selectedOption.id } : action === 'note_tasks' && sourceKey ? { sourceId: sourceKey } : {}), tasks: selectedValues(draft?.tasks, 'tasks'), steps: selectedValues(draft?.steps, 'steps'), milestones: selectedValues(draft?.milestones, 'milestones'), habits: selectedValues(draft?.habits, 'habits'), slots: selectedSlots, categories: selectedValues(draft?.categories, 'categories') };
    if (action === 'task_breakdown' || action === 'goal_plan') { if (!selectedOption) { setError('Hãy chọn một mục hiện có để áp dụng gợi ý.'); return; } }
    if (selection.tasks?.some(task => !task.title.trim()) || selection.steps?.some(step => !step.trim()) || selection.milestones?.some(item => !item.trim()) || selection.habits?.some(habit => !habit.name.trim()) || selection.slots?.some(slot => !slot.title?.trim() || !slot.date || !slot.start || !slot.end)) { setError('Vui lòng điền đầy đủ các mục đã chọn.'); return; }
    savingRef.current = true; setSaving(true); setError(''); setNotice('');
    try { const message = await onApply(selection); setApplied(true); setNotice(message || 'Đã áp dụng các mục đã chọn.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể lưu. Vui lòng thử lại.'); }
    finally { savingRef.current = false; setSaving(false); }
  };

  const checkbox = (key: string, label: string) => <input type="checkbox" aria-label={label} checked={checked.has(key)} onChange={() => toggleItem(key)} className="mt-1 h-4 w-4 shrink-0 accent-indigo-600" />;
  const fieldClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white';
  const buttonClass = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700';

  return <section className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 dark:border-indigo-800 dark:bg-indigo-950/25" aria-label={title}>
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} disabled={locked} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"><Sparkles className="h-4 w-4" />{triggerLabel}{open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</button>
    {locked && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Nhật ký khóa không được gửi cho AI.</p>}
    {open && <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900 sm:p-4">
      <div className="flex items-start justify-between gap-3"><div><h3 className="font-semibold text-slate-900 dark:text-white">{title}</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{description}</p>{secondaryLink && <Link to={secondaryLink.to} className="mt-2 inline-flex text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">{secondaryLink.label}</Link>}</div><button type="button" onClick={() => setOpen(false)} aria-label="Đóng Hỏi AI" className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"><X className="h-4 w-4" /></button></div>
      {actions.length > 1 && <div className="flex flex-wrap gap-2" aria-label="Chọn chức năng AI">{actions.map(item => <button type="button" key={item} disabled={pending || saving} onClick={() => changeAction(item)} aria-pressed={action === item} className={action === item ? 'rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white' : buttonClass}>{AI_ACTION_LABELS[item]}</button>)}</div>}
      {visibleOptions.length > 0 && <fieldset className="space-y-2"><legend className="mb-1 text-sm font-medium text-slate-700 dark:text-slate-200">{optionLabel}</legend>{visibleOptions.length > 6 && <input aria-label="Tìm dữ liệu để gửi" placeholder="Tìm dữ liệu…" value={optionSearch} onChange={event => setOptionSearch(event.target.value)} className={fieldClass} />}<div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-700">{visibleOptions.filter(option => option.label.toLocaleLowerCase('vi').includes(optionSearch.toLocaleLowerCase('vi'))).map(option => <label key={option.id} className="flex cursor-pointer items-start gap-2 rounded p-1 text-sm text-slate-700 hover:bg-indigo-50 dark:text-slate-200 dark:hover:bg-slate-800"><input type="checkbox" disabled={pending || saving} checked={selected.includes(option.id)} onChange={() => toggleOption(option)} className="mt-1 h-4 w-4 shrink-0 accent-indigo-600" /><span className="min-w-0 break-words">{option.label}</span></label>)}{!visibleOptions.some(option => option.label.toLocaleLowerCase('vi').includes(optionSearch.toLocaleLowerCase('vi'))) && <p className="p-1 text-xs text-slate-500 dark:text-slate-400">Không tìm thấy dữ liệu phù hợp.</p>}</div></fieldset>}
      {selectedOptions.length > 0 && !sourceActions.includes(action) && <details className="rounded-lg border border-slate-200 p-2 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300"><summary className="cursor-pointer font-medium">Xem dữ liệu sẽ gửi ({selectedOptions.length})</summary><ul className="mt-2 space-y-1">{selectedOptions.map(option => <li key={option.id}><strong>{option.label}:</strong> {option.value.slice(0, 400)}</li>)}</ul></details>}
      {textActions.includes(action) && <div><label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">{action === 'journal_reflect' ? 'Chỉ đoạn nhật ký bạn chọn' : textLabel}</label><textarea ref={textarea} aria-label={action === 'journal_reflect' ? 'Chỉ đoạn nhật ký bạn chọn' : textLabel} disabled={pending || saving} value={text} onChange={event => { setText(event.target.value); resetResult(); }} maxLength={4000} rows={action === 'transaction_category' ? 2 : 4} placeholder={textPlaceholder} className={`${fieldClass} resize-y`} />{hasTextSelection(action) && <button type="button" onClick={selectText} className="mt-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400">Chỉ dùng đoạn đang bôi đen</button>}</div>}
      {action === 'calendar_suggest' && <div className="grid gap-2 sm:grid-cols-2"><label className="text-sm text-slate-700 dark:text-slate-200">Ngày<input type="date" value={date} onChange={event => { setDate(event.target.value); resetResult(); }} className={fieldClass} /></label><label className="text-sm text-slate-700 dark:text-slate-200">Thời lượng (phút)<input type="number" min={15} max={240} step={15} value={duration} onChange={event => { setDuration(Number(event.target.value)); resetResult(); }} className={fieldClass} /></label>{calendar && <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 sm:col-span-2"><input type="checkbox" checked={includeFree} onChange={event => setIncludeFree(event.target.checked)} className="accent-indigo-600" />Gửi khung giờ trống đã tính từ lịch (không gửi tên sự kiện)</label>}</div>}
      {action === 'finance_scenario' && <div className="grid gap-2 sm:grid-cols-2"><label className="text-sm text-slate-700 dark:text-slate-200">Mục đích<select value={kind} onChange={event => setKind(event.target.value as FinanceScenarioInput['kind'])} className={fieldClass}><option value="savings">Tiết kiệm</option><option value="debt">Trả nợ</option></select></label><label className="text-sm text-slate-700 dark:text-slate-200">Số còn lại (₫)<input type="number" min="0" step="0.01" value={remaining} onChange={event => setRemaining(event.target.value)} className={fieldClass} /></label><label className="text-sm text-slate-700 dark:text-slate-200">Số tiền mỗi tháng (₫)<input type="number" min="0.01" step="0.01" value={monthly} onChange={event => setMonthly(event.target.value)} className={fieldClass} /></label><label className="text-sm text-slate-700 dark:text-slate-200">Hạn (tùy chọn)<input type="date" value={deadline} onChange={event => setDeadline(event.target.value)} className={fieldClass} /></label><p className="text-xs text-slate-500 dark:text-slate-400 sm:col-span-2">Số tháng và hạn dự kiến do ứng dụng tính (ước tính 30 ngày/tháng), không tính lãi/phí và không tự thanh toán.</p></div>}
      <label className="block text-sm text-slate-700 dark:text-slate-200">Hướng dẫn thêm (tùy chọn)<input disabled={pending || saving} value={instruction} onChange={event => setInstruction(event.target.value)} maxLength={500} placeholder="Ví dụ: ưu tiên những việc có thể làm trong 30 phút" className={fieldClass} /></label>
      {action === 'investment_explain' && <p className="text-xs text-amber-700 dark:text-amber-300">Chỉ giải thích dữ liệu bạn nhập; không khuyến nghị mua/bán và không giao dịch.</p>}
      <div className="flex flex-wrap gap-2"><button type="button" disabled={pending || locked} onClick={() => void send()} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}{pending ? 'Đang hỏi AI…' : draft ? 'Hỏi lại AI' : 'Gửi cho AI'}</button><button type="button" disabled={pending || saving} onClick={() => { resetResult(); setText(initialText || ''); setSelected([]); setInstruction(''); }} className={buttonClass}>Bỏ qua / làm lại</button></div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-indigo-50 p-2 text-sm text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">{notice}</p>}
      {action === 'finance_scenario' && scenarios.length > 0 && <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700"><h4 className="mb-2 font-semibold text-slate-900 dark:text-white">Kịch bản tính trong ứng dụng</h4><ul className="space-y-1 text-slate-700 dark:text-slate-200">{scenarios.map(item => <li key={item.label}>{describeScenario(item, kind)}</li>)}</ul></div>}
      {draft && <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="flex items-center justify-between gap-2"><h4 className="font-semibold text-slate-900 dark:text-white">Xem trước gợi ý</h4>{keys.length > 0 && onApply && mutationActions.includes(action) && action !== 'transaction_category' && <button type="button" onClick={() => { setChecked(selectedCount === keys.length ? new Set() : new Set(keys)); }} className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400">{selectedCount === keys.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</button>}</div>
        {onApply && mutationActions.includes(action) && selectedCount > 0 && <p className="text-xs text-slate-500 dark:text-slate-400">{action === 'transaction_category' ? 'Danh mục đầu tiên được chọn sẵn; bạn có thể chọn một danh mục khác trước khi áp dụng.' : 'Các gợi ý đã chọn sẵn khi phù hợp; bạn có thể bỏ chọn hoặc chỉnh sửa trước khi lưu.'}</p>}
        {draft.summary && <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-200">{draft.summary}</p>}
        {draft.tasks?.map((task, index) => <div key={itemKey('tasks', index)} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">{checkbox(itemKey('tasks', index), `Chọn công việc ${index + 1}`)}<div className="grid flex-1 gap-2 sm:grid-cols-2"><input aria-label={`Tiêu đề công việc ${index + 1}`} value={task.title} onChange={event => update('tasks', index, { ...task, title: event.target.value })} className={fieldClass} /><select aria-label={`Ưu tiên công việc ${index + 1}`} value={task.priority || ''} onChange={event => update('tasks', index, { ...task, priority: event.target.value || undefined })} className={fieldClass}><option value="">Ưu tiên: mặc định</option>{Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><input aria-label={`Hạn công việc ${index + 1}`} type="date" value={task.dueDate || ''} onChange={event => update('tasks', index, { ...task, dueDate: event.target.value || undefined })} className={fieldClass} /><textarea aria-label={`Bước nhỏ công việc ${index + 1}`} rows={2} placeholder="Mỗi bước một dòng" value={task.steps?.join('\n') || ''} onChange={event => update('tasks', index, { ...task, steps: event.target.value.split('\n') })} className={fieldClass} /></div></div>)}
        {(['steps', 'milestones', 'categories'] as const).map(type => draft[type]?.map((value, index) => <label key={itemKey(type, index)} className="flex items-center gap-2">{checkbox(itemKey(type, index), `Chọn ${type === 'steps' ? 'bước' : type === 'milestones' ? 'mốc' : 'danh mục'} ${index + 1}`)}<input aria-label={`${type === 'steps' ? 'Bước' : type === 'milestones' ? 'Mốc' : 'Danh mục'} ${index + 1}`} value={value} onChange={event => update(type, index, event.target.value)} className={fieldClass} /></label>))}
        {action === 'habit_plan' && draft.habits?.map((habit, index) => <div key={itemKey('habits', index)} className="flex items-center gap-2">{checkbox(itemKey('habits', index), `Chọn thói quen ${index + 1}`)}<input aria-label={`Thói quen ${index + 1}`} value={habit.name} onChange={event => update('habits', index, { ...habit, name: event.target.value })} className={fieldClass} /><select aria-label={`Tần suất thói quen ${index + 1}`} value={habit.frequency} onChange={event => update('habits', index, { ...habit, frequency: event.target.value as AiHabitSuggestion['frequency'] })} className={fieldClass}><option value="daily">Hằng ngày</option><option value="weekly">Hằng tuần</option></select></div>)}
        {draft.slots?.map((slot, index) => <div key={itemKey('slots', index)} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">{checkbox(itemKey('slots', index), `Chọn khung giờ ${index + 1}`)}<div className="grid flex-1 gap-2 sm:grid-cols-2"><input aria-label={`Tên sự kiện ${index + 1}`} value={slot.title || ''} onChange={event => update('slots', index, { ...slot, title: event.target.value })} className={fieldClass} /><input aria-label={`Ngày sự kiện ${index + 1}`} type="date" value={slot.date} onChange={event => update('slots', index, { ...slot, date: event.target.value })} className={fieldClass} /><input aria-label={`Giờ bắt đầu ${index + 1}`} type="time" value={slot.start} onChange={event => update('slots', index, { ...slot, start: event.target.value })} className={fieldClass} /><input aria-label={`Giờ kết thúc ${index + 1}`} type="time" value={slot.end} onChange={event => update('slots', index, { ...slot, end: event.target.value })} className={fieldClass} /></div></div>)}
        {slotErrors.length > 0 && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{slotErrors.join(' ')}</p>}
        {onApply && mutationActions.includes(action) && keys.length > 0 && <div className="space-y-2"><button type="button" disabled={!selectedCount || saving || applied || slotErrors.length > 0} onClick={() => void apply()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{saving ? 'Đang lưu…' : applied ? 'Đã áp dụng' : applyLabel}{!saving && !applied && selectedCount > 0 && <span aria-hidden="true"> ({selectedCount})</span>}</button><p className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"><ShieldCheck className="h-3.5 w-3.5" />Chỉ lưu khi bạn bấm nút xác nhận; có thể bỏ chọn hoặc sửa trước khi lưu.</p></div>}
      </div>}
    </div>}
  </section>;
}

export function aiScope(userId: string | undefined, source: string | undefined, action: AiAction, text: string): string { return `${userId || 'anonymous'}|${action}|${source || aiRecordId(text)}`; }
