import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, CheckCircle2, ChevronDown, ChevronUp, Loader2, ShieldCheck, X } from 'lucide-react';
import { AI_OPERATION_FIELD_OPTIONS, AI_OPERATION_FIELDS, AI_OPERATION_FORM_FIELDS, AI_OPERATION_GROUPS, AI_OPERATION_LABELS, aiOperationDestructive, aiOperationGroup, aiOperationKindOptions, aiOperationSensitive, aiOperationTitle, aiOperationValidation, type AiOperation, type AiOperationField } from '../../shared/ai-operations';
import { normalizeAiWriteAccess } from '../../shared/ai-settings';
import type { User } from '../types';
import { aiOperationDependencies, applyAiOperations, inspectAiOperations, type AiOperationOutcome } from '../utils/ai-operations';
import { normalizeAiTitle } from '../utils/ai-planning';
import { investmentMaturityDate, investmentTypeLabel, isInterestInvestment } from '../../shared/investments';
import { createAssistantOperationPanel, type AssistantOperationPanelState } from '../lib/assistant-session';
import { INVESTMENTS_TAB_PATH, SAVINGS_TAB_PATH } from '../utils/savings-navigation';

interface Props { operations: AiOperation[]; user: User | null; updateUser: (data: Partial<User>) => Promise<boolean>; onDismiss: () => void; onApplied?: (operations: AiOperation[]) => void; onOutcomes?: (outcomes: AiOperationOutcome[]) => void; sessionState?: AssistantOperationPanelState | null; onSessionChange?: (change: (previous: AssistantOperationPanelState) => AssistantOperationPanelState) => void }
const fieldClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-600 dark:bg-slate-800 dark:text-white';
const buttonClass = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700';
const routes: Record<string, { path: string; label: string }> = { task: { path: '/tasks', label: 'Mở Công việc' }, event: { path: '/calendar', label: 'Mở Lịch' }, journal: { path: '/journal', label: 'Mở Nhật ký' }, transaction: { path: '/finance', label: 'Mở Tài chính' }, budget: { path: '/budgets?tab=budgets', label: 'Mở Ngân sách' }, debt: { path: '/budgets?tab=debts', label: 'Mở Quản lý Nợ' }, savings: { path: SAVINGS_TAB_PATH, label: 'Mở Quỹ tiết kiệm' }, investment: { path: INVESTMENTS_TAB_PATH, label: 'Mở Đầu tư' }, goal: { path: '/self-development?tab=goals', label: 'Mở Mục tiêu phát triển' }, habit: { path: '/self-development?tab=daily', label: 'Mở theo dõi hằng ngày' }, activity: { path: '/self-development?tab=daily', label: 'Mở theo dõi hằng ngày' }, settings: { path: '/settings', label: 'Mở Cài đặt' } };

export function AiOperationsPanel({ operations, user, updateUser, onDismiss, onApplied, onOutcomes, sessionState, onSessionChange }: Props) {
  const [localPanel, setLocalPanel] = useState(() => createAssistantOperationPanel(operations));
  const setPanel = onSessionChange || setLocalPanel;
  const panel = sessionState || localPanel;
  const { drafts, outcomes, saving, notice, error } = panel;
  const selected = new Set(panel.selected);
  const acknowledged = new Set(panel.acknowledged);
  const expanded = new Set(panel.expanded);
  const [checking, setChecking] = useState(true);
  const savingRef = useRef(false);
  const setSelected = (change: Set<number> | ((previous: Set<number>) => Set<number>)) => setPanel(previous => ({ ...previous, selected: [...(typeof change === 'function' ? change(new Set(previous.selected)) : change)] }));
  const setAcknowledged = (change: (previous: Set<number>) => Set<number>) => setPanel(previous => ({ ...previous, acknowledged: [...change(new Set(previous.acknowledged))] }));
  const setExpanded = (change: (previous: Set<number>) => Set<number>) => setPanel(previous => ({ ...previous, expanded: [...change(new Set(previous.expanded))] }));
  const setOutcomes = (change: (previous: Record<number, AiOperationOutcome>) => Record<number, AiOperationOutcome>) => setPanel(previous => ({ ...previous, outcomes: change(previous.outcomes) }));
  const setSaving = (value: boolean) => setPanel(previous => ({ ...previous, saving: value }));
  const setNotice = (value: string) => setPanel(previous => ({ ...previous, notice: value }));
  const setError = (value: string) => setPanel(previous => ({ ...previous, error: value }));
  const access = normalizeAiWriteAccess(user?.settings.aiWriteAccess);
  const dependencies = useMemo(() => user ? aiOperationDependencies(user, updateUser) : null, [user?.id, user?.settings, updateUser]);
  const signature = JSON.stringify(drafts);
  const taskCount = drafts.filter(operation => operation.type === 'task.create').length;

  useEffect(() => {
    if (!dependencies || !drafts.length) { setChecking(false); return; }
    let active = true;
    setChecking(true);
    const timer = window.setTimeout(() => {
      inspectAiOperations(drafts, dependencies).then(results => { if (active) setOutcomes(previous => Object.fromEntries(results.map(result => [result.index, previous[result.index]?.status === 'saved' ? previous[result.index] : result]))); }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không thể kiểm tra thao tác hiện tại.'); }).finally(() => { if (active) setChecking(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [signature, dependencies]);

  const toggle = (index: number) => {
    setPanel(previous => {
      const next = new Set(previous.selected);
      if (next.has(index)) {
        next.delete(index);
        const task = previous.drafts[index]; const title = task.title || previous.lastTaskTitles[index];
        if (task.type === 'task.create' && title && previous.outcomes[index]?.status !== 'skipped') previous.drafts.forEach((operation, itemIndex) => { if (operation.type === 'event.create' && operation.taskRef && normalizeAiTitle(operation.taskRef) === normalizeAiTitle(title)) next.delete(itemIndex); });
      } else next.add(index);
      return { ...previous, selected: [...next], notice: '' };
    });
  };
  const toggleExpanded = (index: number) => setExpanded(previous => { const next = new Set(previous); if (next.has(index)) next.delete(index); else next.add(index); return next; });
  const change = (index: number, field: AiOperationField, value: unknown) => {
    setPanel(previous => {
      const previousTitle = previous.drafts[index].title || previous.lastTaskTitles[index];
      const lastTaskTitles = { ...previous.lastTaskTitles };
      const manualTaskRefs = new Set(previous.manualTaskRefs);
      if (field === 'taskRef') manualTaskRefs.add(index);
      if (field === 'title' && previous.drafts[index].type === 'task.create') { if (previousTitle) lastTaskTitles[index] = previousTitle; if (typeof value === 'string' && value.trim()) lastTaskTitles[index] = value; }
      const drafts = previous.drafts.map((operation, itemIndex) => {
        if (itemIndex !== index) {
          const source = previous.drafts[index];
          if (field === 'title' && source.type === 'task.create' && previousTitle && typeof value === 'string' && value.trim() && operation.type === 'event.create' && !manualTaskRefs.has(itemIndex) && operation.taskRef && normalizeAiTitle(operation.taskRef) === normalizeAiTitle(previousTitle)) return { ...operation, taskRef: value };
          return operation;
        }
        const next = { ...operation } as Record<string, unknown>; if (field === 'mood' && operation.type.startsWith('journal.') && (value === '' || value === null)) next[field] = null; else if (value === '' || value === undefined || value === null) delete next[field]; else next[field] = value;
        if (operation.type.startsWith('investment.') && (field === 'startDate' || field === 'termMonths') && typeof next.startDate === 'string' && typeof next.termMonths === 'number') { const maturity = investmentMaturityDate(next.startDate, next.termMonths); if (maturity) next.maturityDate = maturity; }
        if (operation.type.startsWith('investment.') && field === 'maturityDate') delete next.termMonths;
        return next as unknown as AiOperation;
      });
      const outcomes = { ...previous.outcomes }; delete outcomes[index];
      return { ...previous, drafts, outcomes, acknowledged: previous.acknowledged.filter(item => item !== index), lastTaskTitles, manualTaskRefs: [...manualTaskRefs], notice: '', error: '' };
    });
    setChecking(true);
  };
  const selectedIndexes = [...selected].filter(index => outcomes[index]?.status !== 'saved' && outcomes[index]?.status !== 'skipped');
  const blockers = selectedIndexes.flatMap(index => { const operation = drafts[index]; const validation = aiOperationValidation(operation); const status = outcomes[index]?.status; return validation ? [validation] : status === 'error' || status === 'permission' ? [outcomes[index].message || 'Thao tác chưa sẵn sàng.'] : aiOperationSensitive(operation) && !acknowledged.has(index) ? ['Vui lòng xác nhận riêng các thao tác nhạy cảm hoặc xóa.'] : []; });
  if (selectedIndexes.filter(index => drafts[index].type.endsWith('.delete')).length > 1) blockers.push('Không hỗ trợ xóa hàng loạt. Hãy chọn một mục mỗi lần.');
  const canSave = Boolean(user && selectedIndexes.length && !checking && !saving && !blockers.length);

  const apply = async () => {
    if (!dependencies || !canSave || savingRef.current) return;
    savingRef.current = true; setSaving(true); setError(''); setNotice('');
    try {
      const results = await applyAiOperations(selectedIndexes.map(index => drafts[index]), dependencies);
      const mapped = Object.fromEntries(results.map((result, position) => [selectedIndexes[position], { ...result, index: selectedIndexes[position] }]));
      setOutcomes(previous => ({ ...previous, ...mapped }));
      onOutcomes?.(Object.values(mapped));
      const saved = results.filter(result => result.status === 'saved').length;
      const skipped = results.filter(result => result.status === 'skipped').length;
      const failed = results.filter(result => result.status === 'error' || result.status === 'permission').length;
      setNotice(`Đã lưu ${saved} thao tác${skipped ? `; bỏ qua ${skipped} mục đã có` : ''}${failed ? `; ${failed} mục chưa lưu, xem chi tiết bên dưới` : ''}.`);
      if (saved) onApplied?.(selectedIndexes.filter(index => mapped[index]?.status === 'saved').map(index => drafts[index]));
      if (saved || skipped) setSelected(previous => new Set([...previous].filter(index => mapped[index]?.status !== 'saved' && mapped[index]?.status !== 'skipped')));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không thể lưu thao tác. Vui lòng thử lại.'); }
    finally { savingRef.current = false; setSaving(false); }
  };

  const field = (operation: AiOperation, index: number, name: AiOperationField) => {
    const definition = AI_OPERATION_FIELDS[name]; const value = operation[name]; const id = `ai-operation-${index}-${name}`; const label = definition.label;
    const common = { id, 'aria-label': `${label} ${index + 1}`, disabled: saving || outcomes[index]?.status === 'saved', className: fieldClass };
    if (definition.kind === 'boolean') return <label key={name} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200"><span>{label}</span><input type="checkbox" aria-label={`${label} ${index + 1}`} checked={value === undefined ? name === 'locked' && operation.type === 'journal.create' || name === 'completed' && (operation.type.endsWith('.complete') || operation.type === 'goal.complete_milestone') : Boolean(value)} disabled={saving || outcomes[index]?.status === 'saved'} onChange={event => change(index, name, event.target.checked)} className="h-4 w-4 accent-indigo-600" /></label>;
    if (definition.kind === 'select') { const options = name === 'kind' ? aiOperationKindOptions(operation.type) : definition.options || []; return <label key={name} htmlFor={id} className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}<select {...common} value={typeof value === 'string' ? value : ''} onChange={event => change(index, name, event.target.value || undefined)}><option value="">Chưa chọn / không đổi</option>{options.map(option => <option key={option} value={option}>{name === 'kind' && operation.type.startsWith('investment.') ? investmentTypeLabel(option) : AI_OPERATION_FIELD_OPTIONS[option] || option}</option>)}</select></label>; }
    if (definition.kind === 'list') return <label key={name} htmlFor={id} className="text-xs font-medium text-slate-600 dark:text-slate-300 sm:col-span-2">{label}<textarea {...common} rows={3} value={Array.isArray(value) ? value.join('\n') : ''} onChange={event => change(index, name, event.target.value.split('\n').map(item => item.trim()).filter(Boolean))} /></label>;
    if (definition.kind === 'textarea') return <label key={name} htmlFor={id} className="text-xs font-medium text-slate-600 dark:text-slate-300 sm:col-span-2">{label}<textarea {...common} rows={name === 'content' ? 4 : 2} value={typeof value === 'string' ? value : ''} onChange={event => change(index, name, event.target.value)} /></label>;
    return <label key={name} htmlFor={id} className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}<input {...common} type={definition.kind === 'number' ? 'number' : definition.kind === 'date' ? 'date' : definition.kind === 'time' ? 'time' : 'text'} min={definition.min} max={definition.max} step={definition.step} value={typeof value === 'string' || typeof value === 'number' ? value : ''} onChange={event => change(index, name, definition.kind === 'number' ? event.target.value === '' ? undefined : Number(event.target.value) : event.target.value)} /></label>;
  };

  return <section aria-label="Đề xuất thao tác AI" className="lifeos-panel space-y-4 p-4 sm:p-5">
    <div className="flex items-start justify-between gap-3"><div><h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white"><ShieldCheck className="h-5 w-5 text-indigo-500" /> Đề xuất thao tác</h2><p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Chỉ lưu khi bạn bấm xác nhận. Bạn có thể bỏ chọn, sửa từng trường và kiểm tra cảnh báo; kiểm tra trùng không tự gửi dữ liệu tới Gemini.{taskCount > 0 && ` Có ${taskCount} công việc đề xuất; các bước nhỏ sẽ được lưu cùng công việc bạn chọn.`}</p></div><button type="button" onClick={onDismiss} disabled={saving} aria-label="Đóng đề xuất thao tác" className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-700"><X className="h-4 w-4" /></button></div>
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500 dark:text-slate-400">{selectedIndexes.length}/{drafts.length} thao tác được chọn{checking ? ' · Đang kiểm tra dữ liệu hiện tại…' : ''}</p><div className="flex gap-2"><button type="button" disabled={saving} onClick={() => setSelected(new Set(drafts.map((_, index) => index).filter(index => outcomes[index]?.status !== 'saved' && outcomes[index]?.status !== 'skipped')))} className={buttonClass}>Chọn tất cả</button><button type="button" disabled={saving} onClick={() => setSelected(new Set())} className={buttonClass}>Bỏ chọn tất cả</button></div></div>
    <div className="space-y-3">{drafts.map((operation, index) => {
      const group = aiOperationGroup(operation.type); const previousGroup = index > 0 ? aiOperationGroup(drafts[index - 1].type) : null; const outcome = outcomes[index]; const validation = aiOperationValidation(operation); const sensitive = aiOperationSensitive(operation); const destructive = aiOperationDestructive(operation); const allowed = access[group]; const checked = selected.has(index); const done = outcome?.status === 'saved' || outcome?.status === 'skipped';
      return <div key={index}>{group !== previousGroup && <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{AI_OPERATION_GROUPS[group].label}</h3>}<article className={`rounded-xl border p-3 ${outcome?.status === 'error' || outcome?.status === 'permission' || validation ? 'border-amber-300 dark:border-amber-700' : 'border-slate-200 dark:border-slate-700'}`}>
        <div className="flex items-start gap-2"><input type="checkbox" aria-label={`Chọn thao tác ${index + 1}`} checked={checked} disabled={saving || done} onChange={() => toggle(index)} className="mt-1 h-4 w-4 shrink-0 accent-indigo-600" /><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900 dark:text-white">{AI_OPERATION_LABELS[operation.type]} <span className="font-normal text-slate-500 dark:text-slate-400">· {aiOperationTitle(operation)}</span></p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{AI_OPERATION_GROUPS[group].label}{sensitive ? ' · Nhạy cảm, cần xác nhận riêng' : ''}</p></div><button type="button" onClick={() => toggleExpanded(index)} aria-label={`${expanded.has(index) ? 'Thu gọn' : 'Mở'} thao tác ${index + 1}`} className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700">{expanded.has(index) ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</button></div>
        {expanded.has(index) && <div className="mt-3 grid gap-3 sm:grid-cols-2">{AI_OPERATION_FORM_FIELDS[operation.type].filter(name => { if (!operation.type.startsWith('investment.') || !operation.kind) return true; if (isInterestInvestment(operation.kind)) return !['quantity', 'avgPrice', 'currentPrice'].includes(name); return !['principal', 'annualRate', 'startDate', 'maturityDate', 'termMonths', 'interestReceived', 'institution'].includes(name); }).map(name => field(operation, index, name))}</div>}
        {validation && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{validation}</p>}
        {!allowed && <p className="mt-2 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Quyền ghi nhóm này đang tắt. <Link to="/assistant/settings" className="font-semibold underline">Mở Cài đặt AI</Link></p>}
        {outcome?.message && outcome.message !== validation && <p className={`mt-2 text-xs ${outcome.status === 'error' || outcome.status === 'permission' ? 'text-red-700 dark:text-red-300' : outcome.status === 'saved' ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}`}>{outcome.status === 'saved' && <Check className="mr-1 inline h-3.5 w-3.5" />}{outcome.message}</p>}
        {outcome?.status === 'saved' && routes[operation.type.split('.')[0]] && !operation.type.endsWith('.delete') && <Link to={routes[operation.type.split('.')[0]].path} className="mt-2 inline-flex text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">{routes[operation.type.split('.')[0]].label}</Link>}
        {sensitive && checked && !done && <label className="mt-3 flex items-start gap-2 text-xs font-medium text-amber-800 dark:text-amber-200"><input type="checkbox" aria-label={`Xác nhận riêng thao tác ${index + 1}`} checked={acknowledged.has(index)} disabled={saving || !allowed} onChange={event => setAcknowledged(previous => { const next = new Set(previous); if (event.target.checked) next.add(index); else next.delete(index); return next; })} className="mt-0.5 h-4 w-4 accent-amber-600" />{destructive ? 'Tôi xác nhận xóa hoặc mở khóa mục này.' : 'Tôi xác nhận thao tác nhạy cảm này.'}</label>}
      </article></div>;
    })}</div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">{notice}</p>}
    <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => void apply()} disabled={!canSave} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}{saving ? 'Đang lưu…' : 'Xác nhận & lưu'}{!saving && selectedIndexes.length > 0 && <span aria-hidden="true">({selectedIndexes.length})</span>}</button><button type="button" onClick={onDismiss} disabled={saving} className={buttonClass}>Hủy / bỏ qua</button></div>
    {blockers.length > 0 && selectedIndexes.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{selectedIndexes.filter(index => drafts[index].type.endsWith('.delete')).length > 1 ? 'Không hỗ trợ xóa hàng loạt. Hãy chọn một mục mỗi lần.' : 'Có mục cần sửa hoặc xác nhận riêng; xem chi tiết phía trên.'}</p>}
  </section>;
}
