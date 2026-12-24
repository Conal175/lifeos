import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, BarChart3, CalendarDays, Check, CheckCircle2, Flame, Link2, ListChecks, Pencil, Plus, Search, Sparkles, Target, Trash2, X } from 'lucide-react';
import { format } from 'date-fns';
import { vi } from 'date-fns/locale';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import type { Activity, Goal, Habit } from '../types';
import { calendarDate, getDaysFromNow, getLocalDateString, parseLocalDate } from '../utils/date';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel, type AiApplySelection } from '../components/AiActionPanel';
import type { AiAction } from '../../shared/ai-actions';
import { aiMilestoneId, aiRecordId, normalizeAiTitle } from '../utils/ai-planning';
import { getErrorMessage } from '../utils/errors';
import { activityLogsAfterValue, dailyDates, dailyDone, dailyFilterMatches, dailyStreak, DEVELOPMENT_COLORS, DEVELOPMENT_GOAL_CATEGORIES, DEVELOPMENT_ICONS, DEVELOPMENT_PRESETS, developmentMatches, developmentNameKey, developmentNumber, developmentTab, groupDailyItems, goalProgress, habitDatesAfterToggle, habitDone, legacyDailyFilter, metricGroups, metricNote, metricValue, parseMilestones, relatedGoals, uniqueDevelopmentTitles, validDevelopmentDate, weekDates, type DailyFilter, type DailyGroup, type DailyPreset, type DevelopmentTab, type MetricGroup } from '../utils/self-development';

const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25 disabled:cursor-not-allowed disabled:opacity-65 dark:border-slate-600 dark:bg-slate-700 dark:text-white';
const iconButton = 'rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-indigo-300';
const dailyFilters: { id: DailyFilter; label: string }[] = [{ id: 'all', label: 'Tất cả' }, { id: 'pending', label: 'Chưa ghi hôm nay' }, { id: 'done', label: 'Đã thực hiện' }, { id: 'check', label: 'Đánh dấu' }, { id: 'metric', label: 'Ghi số liệu' }];
const safeColor = (value?: string) => value && /^#[0-9a-f]{6}$/i.test(value) ? value : value && /^#[0-9a-f]{3}$/i.test(value) ? `#${value.slice(1).split('').map(char => char + char).join('')}` : '#6366f1';
const displayDate = (value?: string | null) => value && validDevelopmentDate(value.split('T')[0]) ? format(parseLocalDate(value), 'dd/MM/yyyy') : '';
const number = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const initialFilter = (): DailyFilter => { const params = new URLSearchParams(window.location.search); const filter = params.get('filter'); return dailyFilters.some(item => item.id === filter) ? filter as DailyFilter : legacyDailyFilter(params.get('tab')); };

interface DailyForm { name: string; icon: string; color: string; check: boolean; metric: boolean; frequency: 'daily' | 'weekly'; unit: string; target: string; metricKey: string }
interface GoalForm { title: string; category: string; deadline: string; milestones: string }
interface LogForm { groupKey: string; metricKey: string; date: string; value: string; note: string; checked: boolean; checkedBaseline: boolean; checkTouched: boolean }
type DeleteTarget = { kind: 'daily'; group: DailyGroup; removed: string[] } | { kind: 'goal'; goal: Goal };

const emptyDaily = (): DailyForm => ({ name: '', icon: '🎯', color: '#6366f1', check: true, metric: false, frequency: 'daily', unit: 'lần', target: '1', metricKey: '' });
const emptyGoal = (): GoalForm => ({ title: '', category: 'Cá nhân', deadline: calendarDate(getDaysFromNow(90)), milestones: '' });
const fromGroup = (group: DailyGroup): DailyForm => {
  const metric = metricGroups(group)[0]; const habit = group.habits[0];
  return { name: group.name, icon: group.icon, color: safeColor(group.color), check: group.habits.length > 0, metric: Boolean(metric), frequency: habit?.frequency || 'daily', unit: metric?.unit || 'lần', target: metric?.target ? String(metric.target) : '1', metricKey: metric?.key || '' };
};
const fromPreset = (preset: DailyPreset): DailyForm => ({ ...emptyDaily(), name: preset.name, icon: preset.icon, color: preset.color, check: preset.mode === 'check', metric: preset.mode === 'metric', unit: preset.unit || 'lần', target: String(preset.target || 1) });

function DevelopmentModal({ title, children, onClose, confirm = false }: { title: string; children: ReactNode; onClose: () => void; confirm?: boolean }) {
  const titleId = useId(); const dialog = useRef<HTMLDivElement>(null); const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => { const first = dialog.current?.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled)') || dialog.current?.querySelector<HTMLElement>('button:not(:disabled)'); first?.focus(); }, 0);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); }
      if (event.key !== 'Tab') return;
      const items = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]') || []);
      if (!items.length) return; const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', keydown);
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', keydown); if (previous?.isConnected && previous !== document.body) previous.focus(); };
  }, []);
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} role={confirm ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby={titleId} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-gray-800 sm:rounded-2xl">
      <div className="mb-4 flex items-center justify-between gap-3"><h2 id={titleId} className="text-lg font-bold text-slate-900 dark:text-white">{title}</h2><button type="button" onClick={onClose} aria-label="Đóng hộp thoại" className={iconButton}><X className="h-5 w-5" /></button></div>{children}
    </div>
  </div>;
}

export function SelfDevelopment() {
  const { user } = useApp();
  const { data: activities = [], isLoading: loadA, addRecord: addAct, updateRecord: updateAct, deleteRecord: delAct, error: activityError, mutationError: activityMutationError, refetch: retryActivities, isSaving: savingActivity } = useTableData<Activity>('activities');
  const { data: habits = [], isLoading: loadH, addRecord: addHab, updateRecord: updateHab, deleteRecord: delHab, error: habitError, mutationError: habitMutationError, refetch: retryHabits, isSaving: savingHabit } = useTableData<Habit>('habits');
  const { data: goals = [], isLoading: loadG, addRecord: addGoal, updateRecord: updateGoal, deleteRecord: delGoal, error: goalError, mutationError: goalMutationError, refetch: retryGoals, isSaving: savingGoal } = useTableData<Goal>('goals');
  const [tab, setTab] = useState<DevelopmentTab>(() => developmentTab(new URLSearchParams(window.location.search).get('tab')));
  const [filter, setFilter] = useState<DailyFilter>(initialFilter);
  const [search, setSearch] = useState(''); const [goalSearch, setGoalSearch] = useState('');
  const [dailyModal, setDailyModal] = useState<{ key: string | null } | null>(null); const [dailyForm, setDailyForm] = useState<DailyForm>(emptyDaily);
  const [goalModal, setGoalModal] = useState<{ id: string | null } | null>(null); const [goalForm, setGoalForm] = useState<GoalForm>(emptyGoal);
  const [logModal, setLogModal] = useState<LogForm | null>(null); const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [busy, setBusy] = useState(false); const busyRef = useRef(false); const [actionError, setActionError] = useState(''); const [notice, setNotice] = useState('');
  const today = getLocalDateString(); const days = weekDates(today);
  const groups = useMemo(() => groupDailyItems(habits, activities), [habits, activities]);
  const completed = groups.filter(group => dailyDone(group, today)).length;
  const bestStreak = Math.max(0, ...groups.map(group => dailyStreak(group, today)));
  const completedGoals = goals.filter(goal => { const progress = goalProgress(goal); return progress.total > 0 && progress.done === progress.total; }).length;
  const dailyLoading = loadH || loadA; const loading = dailyLoading || loadG; const saving = busy || savingHabit || savingActivity || savingGoal;
  const modalOpen = Boolean(dailyModal || goalModal || logModal || deleteTarget);
  const mutationError = actionError || habitMutationError || activityMutationError || goalMutationError;
  const filtered = groups.filter(group => dailyFilterMatches(group, filter, today) && developmentMatches(group.name, search));
  const filteredGoals = goals.filter(goal => developmentMatches(goal.title, goalSearch) || developmentMatches(goal.category || '', goalSearch) || (goal.milestones || []).some(item => developmentMatches(item.title, goalSearch)));
  const editingGroup = dailyModal?.key ? groups.find(group => group.key === dailyModal.key) : undefined;
  const editingMetrics = editingGroup ? metricGroups(editingGroup) : [];
  const selectedMetric = editingMetrics.find(metric => metric.key === dailyForm.metricKey);
  const logGroup = logModal ? groups.find(group => group.key === logModal.groupKey) : undefined;
  const logMetric = logGroup && logModal ? metricGroups(logGroup).find(metric => metric.key === logModal.metricKey) : undefined;

  useEffect(() => {
    const sync = () => { const params = new URLSearchParams(window.location.search); setTab(developmentTab(params.get('tab'))); setFilter(initialFilter()); };
    window.addEventListener('popstate', sync); return () => window.removeEventListener('popstate', sync);
  }, []);

  const writeUrl = (nextTab: DevelopmentTab, nextFilter: DailyFilter = 'all') => {
    const url = new URL(window.location.href); url.searchParams.set('tab', nextTab);
    if (nextTab === 'daily' && nextFilter !== 'all') url.searchParams.set('filter', nextFilter); else url.searchParams.delete('filter');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  };
  const switchTab = (next: DevelopmentTab) => { setTab(next); setFilter('all'); setSearch(''); setGoalSearch(''); setActionError(''); setNotice(''); writeUrl(next); };
  const chooseFilter = (next: DailyFilter) => { setFilter(next); writeUrl('daily', next); };
  const goToGoal = (goal: Goal) => { setTab('goals'); setGoalSearch(goal.title); setActionError(''); setNotice(''); writeUrl('goals'); };
  const goToDaily = (group: DailyGroup) => { setTab('daily'); setFilter('all'); setSearch(group.name); setActionError(''); setNotice(''); writeUrl('daily'); };
  const clear = () => { setActionError(''); setNotice(''); };
  const closeModal = () => { if (busyRef.current) return; setDailyModal(null); setGoalModal(null); setLogModal(null); setDeleteTarget(null); clear(); };

  const run = async (task: () => Promise<boolean>, failure: string): Promise<boolean> => {
    if (busyRef.current) return false; busyRef.current = true; setBusy(true); setActionError(''); setNotice('');
    try { const saved = await task(); if (!saved) setActionError(failure); return saved; }
    catch (error) { setActionError(getErrorMessage(error) || failure); return false; }
    finally { busyRef.current = false; setBusy(false); }
  };
  const latestDaily = async () => {
    const [h, a] = await Promise.all([retryHabits?.(), retryActivities?.()]);
    if (h?.error || a?.error) throw new Error('Không thể kiểm tra dữ liệu hiện tại. Vui lòng thử lại.');
    return groupDailyItems(h?.data || habits, a?.data || activities);
  };
  const latestGoals = async () => { const latest = await retryGoals?.(); if (latest?.error) throw new Error('Không thể kiểm tra mục tiêu hiện tại. Vui lòng thử lại.'); return latest?.data || goals; };

  const openDaily = (group?: DailyGroup, initial?: Partial<DailyForm>) => { clear(); setDailyModal({ key: group?.key || null }); setDailyForm({ ...(group ? fromGroup(group) : emptyDaily()), ...initial }); };
  const choosePreset = (preset: DailyPreset) => { const existing = groups.find(group => group.key === developmentNameKey(preset.name)); if (existing) { openDaily(existing); setNotice('Mục này đã có; bạn có thể chỉnh sửa hoặc thêm kiểu theo dõi.'); } else setDailyForm(fromPreset(preset)); };
  const selectMetric = (key: string) => { const metric = editingMetrics.find(item => item.key === key); setDailyForm(current => ({ ...current, metricKey: key, unit: metric?.unit || 'lần', target: metric?.target ? String(metric.target) : '1' })); };
  const addHabit = async (name: string, icon: string, color: string, frequency: 'daily' | 'weekly') => addHab({ id: aiRecordId(`${user?.id || 'anonymous'}|development-habit|${developmentNameKey(name)}`), name, icon, color, frequency, completedDates: [], streak: 0 });
  const addActivity = async (name: string, icon: string, color: string, unit: string, target: number) => addAct({ id: aiRecordId(`${user?.id || 'anonymous'}|development-activity|${developmentNameKey(name)}|${developmentNameKey(unit)}`), name, icon, color, unit, targetPerDay: target, logs: [] });

  const saveDaily = async (event: FormEvent) => {
    event.preventDefault(); if (busyRef.current) return;
    const name = dailyForm.name.trim(); if (!developmentNameKey(name)) { setActionError('Vui lòng nhập tên theo dõi.'); return; }
    if (!dailyForm.check && !dailyForm.metric) { setActionError('Hãy chọn ít nhất một cách theo dõi.'); return; }
    const target = dailyForm.metric ? developmentNumber(dailyForm.target) : null;
    if (dailyForm.metric && target === null) { setActionError('Mục tiêu phải lớn hơn 0, tối đa 2 chữ số thập phân.'); return; }
    const unit = dailyForm.unit.trim() || 'lần'; let close = true;
    const saved = await run(async () => {
      const current = await latestDaily(); const key = developmentNameKey(name);
      let group = dailyModal?.key ? current.find(item => item.key === dailyModal.key) : undefined;
      if (dailyModal?.key && !group) throw new Error('Không tìm thấy mục đang sửa. Hãy tải lại trang.');
      const destination = current.find(item => item.key === key && item.key !== group?.key);
      if (!group && destination) {
        const missing = dailyForm.check && !destination.habits.length || dailyForm.metric && !destination.activities.length;
        if (!missing) { close = false; const matching = metricGroups(destination).find(metric => metric.key === developmentNameKey(unit)); openDaily(destination, dailyForm.metric && matching ? { target: dailyForm.target, metricKey: matching.key } : undefined); setNotice('Mục cùng tên đã có; bạn có thể chỉnh sửa hoặc thêm kiểu theo dõi.'); return true; }
        group = destination;
      }
      if (group && destination) group = { ...group, habits: [...group.habits, ...destination.habits], activities: [...group.activities, ...destination.activities] };
      const combined = group || { key, name, icon: dailyForm.icon, color: dailyForm.color, habits: [], activities: [] };
      const metrics = metricGroups(combined); const activeMetric = metrics.find(item => item.key === (selectedMetric?.key || dailyForm.metricKey)) || (dailyForm.metricKey === 'new' ? metrics.find(item => item.key === developmentNameKey(unit)) : undefined);
      for (const habit of combined.habits) { if (!await updateHab({ id: habit.id, data: { name, icon: dailyForm.icon, color: dailyForm.color, frequency: dailyForm.frequency } })) return false; }
      for (const activity of combined.activities) {
        const metric = metrics.find(item => item.activities.some(item => item.id === activity.id));
        if (!await updateAct({ id: activity.id, data: { name, icon: dailyForm.icon, color: dailyForm.color, ...(dailyForm.metric && metric && metric === activeMetric && target !== null ? { targetPerDay: target } : {}) } })) return false;
      }
      if (dailyForm.check && !combined.habits.length && !await addHabit(name, dailyForm.icon, dailyForm.color, dailyForm.frequency)) return false;
      if (dailyForm.metric && target !== null && !activeMetric && (dailyForm.metricKey === 'new' || !combined.activities.length) && !await addActivity(name, dailyForm.icon, dailyForm.color, unit, target)) return false;
      if (dailyForm.metric && target !== null && !activeMetric && combined.activities.length && dailyForm.metricKey !== 'new') {
        const first = metrics[0]; if (first) for (const activity of first.activities) if (!await updateAct({ id: activity.id, data: { targetPerDay: target } })) return false;
      }
      return true;
    }, 'Không thể lưu theo dõi. Dữ liệu cũ vẫn được giữ; vui lòng thử lại.');
    if (saved && close) { setDailyModal(null); setNotice('Đã lưu theo dõi; lịch sử cũ được giữ.'); }
  };

  const setHabit = async (group: DailyGroup, date: string, done: boolean) => {
    for (const habit of group.habits) if (!await updateHab({ id: habit.id, data: { completedDates: habitDatesAfterToggle(habit, date, done) } })) return false;
    return true;
  };
  const toggleHabit = (group: DailyGroup, date: string) => { if (!group.habits.length || !validDevelopmentDate(date)) return; void run(async () => { const current = (await latestDaily()).find(item => item.key === group.key); if (!current?.habits.length) throw new Error('Không tìm thấy thói quen hiện tại. Hãy tải lại trang.'); return setHabit(current, date, !habitDone(current, date)); }, 'Không thể cập nhật đánh dấu. Vui lòng thử lại.'); };
  const writeMetricRecords = async (group: DailyGroup, metric: MetricGroup, date: string, value: number, note?: string, checked?: boolean) => {
    for (const activity of metric.activities) if (!await updateAct({ id: activity.id, data: { logs: activityLogsAfterValue(activity, date, value, note) } })) return false;
    if (group.habits.length && (checked !== undefined || value > 0)) if (!await setHabit(group, date, checked ?? true)) return false;
    return true;
  };
  const currentMetric = async (group: DailyGroup, metric: MetricGroup) => { const current = (await latestDaily()).find(item => item.key === group.key); const found = current && metricGroups(current).find(item => item.key === metric.key); if (!current || !found) throw new Error('Không tìm thấy số liệu hiện tại. Hãy tải lại trang.'); return { group: current, metric: found }; };
  const writeMetric = async (group: DailyGroup, metric: MetricGroup, date: string, value: number, note?: string, checked?: boolean) => { const current = await currentMetric(group, metric); return writeMetricRecords(current.group, current.metric, date, value, note, checked); };
  const quickMetric = (group: DailyGroup, metric: MetricGroup) => { void run(async () => { const current = await currentMetric(group, metric); if (metricValue(current.metric, today) !== undefined) { openLog(current.group, current.metric, today); return true; } return writeMetricRecords(current.group, current.metric, today, current.metric.target > 0 ? current.metric.target : 1); }, 'Không thể ghi nhanh số liệu. Vui lòng thử lại.'); };
  const openLog = (group: DailyGroup, metric: MetricGroup, date = today) => { clear(); const value = metricValue(metric, date); const checked = habitDone(group, date); setLogModal({ groupKey: group.key, metricKey: metric.key, date, value: value === undefined ? '' : String(value), note: metricNote(metric, date) || '', checked, checkedBaseline: checked, checkTouched: false }); };
  const changeLogDate = (date: string) => { if (!logModal || !logGroup || !logMetric) return; const value = metricValue(logMetric, date); const checked = habitDone(logGroup, date); setLogModal({ ...logModal, date, value: value === undefined ? '' : String(value), note: metricNote(logMetric, date) || '', checked, checkedBaseline: checked, checkTouched: false }); };
  const saveLog = async (event: FormEvent) => {
    event.preventDefault(); if (!logModal || !logGroup || !logMetric) return;
    if (!validDevelopmentDate(logModal.date)) { setActionError('Vui lòng chọn ngày hợp lệ.'); return; }
    const value = developmentNumber(logModal.value, true); if (value === null) { setActionError('Nhập số không âm, tối đa 2 chữ số thập phân. Nhập 0 để xóa ghi nhận.'); return; }
    const checked = logModal.checkTouched ? logModal.checked : value > 0 ? true : undefined;
    if (await run(() => writeMetric(logGroup, logMetric, logModal.date, value, logModal.note, checked), 'Không thể lưu ghi nhận. Vui lòng thử lại.')) { setLogModal(null); setNotice('Đã lưu ghi nhận.'); }
  };

  const openGoal = (goal?: Goal) => { clear(); setGoalModal({ id: goal?.id || null }); setGoalForm(goal ? { title: goal.title, category: goal.category || 'Cá nhân', deadline: goal.deadline?.split('T')[0] || '', milestones: (goal.milestones || []).map(item => item.title).join('\n') } : emptyGoal()); };
  const saveGoal = async (event: FormEvent) => {
    event.preventDefault(); if (busyRef.current) return; const title = goalForm.title.trim();
    if (!developmentNameKey(title)) { setActionError('Vui lòng nhập tên mục tiêu.'); return; }
    if (goalForm.deadline && !validDevelopmentDate(goalForm.deadline)) { setActionError('Vui lòng chọn hạn hợp lệ.'); return; }
    let close = true;
    const saved = await run(async () => {
      const current = await latestGoals(); const existing = goalModal?.id ? current.find(goal => goal.id === goalModal.id) : undefined;
      if (goalModal?.id && !existing) throw new Error('Không tìm thấy mục tiêu đang sửa. Hãy tải lại trang.');
      const duplicate = current.find(goal => goal.id !== goalModal?.id && developmentNameKey(goal.title) === developmentNameKey(title));
      if (!goalModal?.id && duplicate) {
        close = false; openGoal(duplicate); const existingTitles = (duplicate.milestones || []).map(item => item.title); const extra = uniqueDevelopmentTitles(goalForm.milestones.split('\n'), existingTitles);
        if (extra.length) setGoalForm(current => ({ ...current, milestones: [...existingTitles, ...extra].join('\n') }));
        setNotice(extra.length ? 'Mục tiêu cùng tên đã có; các cột mốc mới đã được thêm vào biểu mẫu, chưa lưu.' : 'Mục tiêu cùng tên đã có; bạn đang chỉnh sửa mục hiện tại.'); return true;
      }
      if (goalModal?.id && duplicate) throw new Error('Tên mục tiêu này đã được dùng. Hãy chọn tên khác để tránh trùng.');
      const milestones = parseMilestones(goalForm.milestones, existing?.milestones || [], existing?.id || aiRecordId(`${user?.id || 'anonymous'}|development-goal|${developmentNameKey(title)}`));
      const data = { title, category: goalForm.category, deadline: goalForm.deadline || null, milestones };
      return existing ? updateGoal({ id: existing.id, data }) : addGoal({ ...data, id: aiRecordId(`${user?.id || 'anonymous'}|development-goal|${developmentNameKey(title)}`) });
    }, 'Không thể lưu mục tiêu. Vui lòng thử lại.');
    if (saved && close) { setGoalModal(null); setNotice('Đã lưu mục tiêu.'); }
  };
  const completeMilestone = (goal: Goal, id: string) => { void run(async () => { const current = (await latestGoals()).find(item => item.id === goal.id); if (!current) throw new Error('Không tìm thấy mục tiêu hiện tại. Hãy tải lại trang.'); const milestones = (current.milestones || []).map(item => item.id === id ? { ...item, completed: !item.completed } : item); return updateGoal({ id: current.id, data: { milestones } }); }, 'Không thể cập nhật cột mốc. Vui lòng thử lại.'); };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const saved = await run(async () => {
      if (deleteTarget.kind === 'goal') { if (!(await latestGoals()).some(goal => goal.id === deleteTarget.goal.id)) return true; return delGoal(deleteTarget.goal.id); }
      const current = (await latestDaily()).find(group => group.key === deleteTarget.group.key); if (!current) return true;
      const available = new Set([...current.habits, ...current.activities].map(item => item.id)); const removed = new Set(deleteTarget.removed);
      for (const habit of deleteTarget.group.habits) { if (removed.has(habit.id) || !available.has(habit.id)) continue; if (!await delHab(habit.id)) return false; removed.add(habit.id); setDeleteTarget({ ...deleteTarget, removed: [...removed] }); }
      for (const activity of deleteTarget.group.activities) { if (removed.has(activity.id) || !available.has(activity.id)) continue; if (!await delAct(activity.id)) return false; removed.add(activity.id); setDeleteTarget({ ...deleteTarget, removed: [...removed] }); }
      return true;
    }, 'Không thể xóa toàn bộ mục. Các phần đã xóa không bị xử lý lại; hãy thử lại.');
    if (saved) { setDeleteTarget(null); setNotice('Đã xóa mục.'); }
  };

  const applyAi = async (selection: AiApplySelection) => {
    if (selection.action === 'goal_plan') {
      if (!selection.sourceId || !selection.milestones?.length) throw new Error('Hãy chọn mục tiêu và ít nhất một mốc.');
      const goal = (await latestGoals()).find(item => item.id === selection.sourceId); if (!goal) throw new Error('Không tìm thấy mục tiêu đã chọn. Vui lòng tải lại.');
      const milestones = uniqueDevelopmentTitles(selection.milestones, (goal.milestones || []).map(item => item.title));
      if (!milestones.length) return 'Các mốc đã có trong mục tiêu; không tạo trùng.';
      if (!await updateGoal({ id: goal.id, data: { milestones: [...(goal.milestones || []), ...milestones.map(title => ({ id: aiMilestoneId(goal.id, title), title, completed: false }))] } })) throw new Error('Không thể lưu mốc. Vui lòng thử lại.');
      return `Đã thêm ${milestones.length} mốc vào mục tiêu.`;
    }
    if (selection.action === 'habit_plan') {
      const current = await latestDaily(); let saved = 0; let skipped = 0;
      const existing = new Set(current.map(group => group.key));
      for (const habit of selection.habits || []) {
        const key = developmentNameKey(habit.name); if (!key || existing.has(key)) { skipped++; continue; }
        const id = aiRecordId(`${user?.id || 'anonymous'}|habit|${normalizeAiTitle(habit.name)}`);
        if (!await addHab({ id, name: habit.name.trim(), icon: '🎯', color: '#6366f1', frequency: habit.frequency, completedDates: [], streak: 0 })) throw new Error('Không thể lưu một thói quen. Các mục đã lưu sẽ không bị tạo lại khi thử lại.');
        existing.add(key); saved++;
      }
      return `Đã lưu ${saved} mục theo dõi${skipped ? `; bỏ qua ${skipped} mục đã có` : ''}.`;
    }
  };

  const aiOptions = [
    ...goals.map(goal => ({ id: goal.id, label: `Mục tiêu: ${goal.title}`, value: goal.milestones?.length ? `Mốc hiện có: ${goal.milestones.map(item => `${item.title}${item.completed ? ' (đã xong)' : ''}`).join('; ')}` : goal.title, text: `${goal.title}${goal.deadline ? `; hạn ${goal.deadline}` : ''}`, actions: ['goal_plan', 'weekly_plan', 'progress_reflect'] as AiAction[] })),
    ...groups.map(group => ({ id: `daily:${group.key}`, label: `Theo dõi: ${group.name}`, value: `${group.name}; ${dailyDates(group).length} ngày thực hiện; chuỗi ${dailyStreak(group, today)}.${metricGroups(group).length ? ` Số liệu: ${metricGroups(group).map(metric => `${metric.target} ${metric.unit}/ngày`).join('; ')}.` : ''}`, actions: ['habit_plan', 'weekly_plan', 'progress_reflect'] as AiAction[] })),
  ];

  return <div className="lifeos-page space-y-6 p-4 md:p-6">
    <DataFeedback error={habitError || activityError || goalError} mutationError={modalOpen ? undefined : mutationError} onRetry={() => { if (habitError) retryHabits(); if (activityError) retryActivities(); if (goalError) retryGoals(); }} />
    <div className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900 dark:text-white"><Sparkles className="h-7 w-7 text-indigo-500" aria-hidden="true" /> Phát triển bản thân</h1><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Gộp thói quen và hoạt động cùng tên; theo dõi mỗi ngày và kết nối với mục tiêu dài hạn.</p></div></div>
    <AiActionPanel actions={['goal_plan', 'habit_plan', 'weekly_plan', 'progress_reflect']} title="AI cho phát triển bản thân" description="Chọn mục tiêu hoặc theo dõi để AI xử lý. Mốc và mục theo dõi chỉ được lưu sau khi bạn xác nhận; mục trùng tên không được tạo lại." optionLabel="Chọn dữ liệu (không tự gửi)" options={aiOptions} onApply={applyAi} />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Tổng quan phát triển bản thân">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-slate-600 dark:text-slate-300 sm:text-sm">Mục theo dõi</p><ListChecks className="h-5 w-5 text-indigo-500" aria-hidden="true" /></div><p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{dailyLoading ? '—' : groups.length}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Thói quen & hoạt động gộp chung</p></div>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-emerald-800 dark:text-emerald-300 sm:text-sm">Đã thực hiện hôm nay</p><CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" /></div><p className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-300">{dailyLoading ? '—' : `${completed}/${groups.length}`}</p><p className="mt-1 text-xs text-emerald-800/80 dark:text-emerald-300/80">Mỗi mục chỉ tính một lần</p></div>
      <div className="rounded-xl border border-orange-200 bg-orange-50 p-4 dark:border-orange-900/60 dark:bg-orange-950/25"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-orange-800 dark:text-orange-300 sm:text-sm">Chuỗi tốt nhất</p><Flame className="h-5 w-5 text-orange-500" aria-hidden="true" /></div><p className="mt-2 text-2xl font-bold text-orange-700 dark:text-orange-300">{dailyLoading ? '—' : bestStreak}</p><p className="mt-1 text-xs text-orange-800/80 dark:text-orange-300/80">Ngày liên tiếp gần nhất</p></div>
      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/25"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-indigo-800 dark:text-indigo-300 sm:text-sm">Mục tiêu dài hạn</p><Target className="h-5 w-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" /></div><p className="mt-2 text-2xl font-bold text-indigo-700 dark:text-indigo-300">{loadG ? '—' : goals.length}</p><p className="mt-1 text-xs text-indigo-800/80 dark:text-indigo-300/80">{loadG ? 'Đang tải mục tiêu…' : `${completedGoals} mục tiêu đã hoàn thành`}</p></div>
    </div>
    <nav className="flex w-full gap-1 overflow-x-auto rounded-xl bg-gray-100 p-1 dark:bg-gray-800 sm:w-fit" aria-label="Nhóm phát triển bản thân">
      <button type="button" aria-label="Thói quen & hoạt động" aria-pressed={tab === 'daily'} onClick={() => switchTab('daily')} className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium ${tab === 'daily' ? 'bg-white text-indigo-600 shadow-sm dark:bg-gray-700 dark:text-indigo-300' : 'text-slate-600 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-300'}`}><ListChecks className="h-4 w-4" /> Thói quen & hoạt động <span aria-hidden="true" className="rounded-full bg-slate-200 px-1.5 py-0.5 text-xs dark:bg-slate-600">{groups.length}</span></button>
      <button type="button" aria-label="Mục tiêu" aria-pressed={tab === 'goals'} onClick={() => switchTab('goals')} className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium ${tab === 'goals' ? 'bg-white text-indigo-600 shadow-sm dark:bg-gray-700 dark:text-indigo-300' : 'text-slate-600 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-300'}`}><Target className="h-4 w-4" /> Mục tiêu <span aria-hidden="true" className="rounded-full bg-slate-200 px-1.5 py-0.5 text-xs dark:bg-slate-600">{goals.length}</span></button>
    </nav>
    {loading && <p role="status" className="text-sm text-slate-500 dark:text-slate-400">Đang tải dữ liệu phát triển…</p>}
    {!modalOpen && notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-300">{notice}</p>}

    {tab === 'daily' && <section className="space-y-4" aria-label="Theo dõi hằng ngày">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-900 dark:text-white">Theo dõi hằng ngày</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Một mục cho mỗi việc: đánh dấu hoàn thành, ghi số liệu hoặc dùng cả hai.</p></div><button type="button" onClick={() => openDaily()} className={primary}><Plus className="h-4 w-4" /> Thêm theo dõi</button></div>
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex max-w-full flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800" aria-label="Lọc theo dõi">{dailyFilters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => chooseFilter(item.id)} className={`rounded-lg px-3 py-1.5 text-xs font-medium sm:text-sm ${filter === item.id ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-700 dark:text-indigo-300' : 'text-slate-600 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-300'}`}>{item.label}</button>)}</div><label className="relative w-full sm:w-64"><span className="sr-only">Tìm theo dõi</span><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" /><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Tìm thói quen hoặc hoạt động…" className={`${field} pl-9`} /></label></div>
      {!dailyLoading && !filtered.length && <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-600 dark:bg-gray-800"><ListChecks className="mx-auto mb-3 h-8 w-8 text-indigo-400" aria-hidden="true" /><p className="font-semibold text-slate-800 dark:text-white">{groups.length ? 'Không có mục phù hợp.' : 'Chưa có mục theo dõi nào.'}</p><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{groups.length ? 'Thử tìm tên khác hoặc xóa bộ lọc.' : 'Bắt đầu với một thói quen hoặc hoạt động bạn muốn duy trì.'}</p>{groups.length > 0 && <button type="button" onClick={() => { setSearch(''); chooseFilter('all'); }} className={`${secondary} mt-4`}>Xóa bộ lọc</button>}</div>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map(group => { const metrics = metricGroups(group); const checked = habitDone(group, today); const done = dailyDone(group, today); const streak = dailyStreak(group, today); const linked = relatedGoals(group, goals); const color = safeColor(group.color); const chartMetric = metrics[0]; return <article key={group.key} data-development-item={group.key} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-gray-800">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4 dark:border-slate-700" style={{ backgroundColor: `${color}10` }}><div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-xl shadow-sm dark:bg-slate-700" aria-hidden="true">{group.icon}</span><div className="min-w-0"><h3 className="truncate font-bold text-slate-900 dark:text-white" title={group.name}>{group.name}</h3><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{group.habits.length ? group.habits[0].frequency === 'weekly' ? 'Thói quen hằng tuần' : 'Thói quen hằng ngày' : 'Hoạt động hằng ngày'}{metrics.length > 0 && group.habits.length > 0 ? ' · Có số liệu' : ''}</p></div></div><div className="flex shrink-0"><button type="button" onClick={() => openDaily(group)} aria-label={`Sửa: ${group.name}`} title="Sửa theo dõi" className={iconButton}><Pencil className="h-4 w-4" /></button><button type="button" onClick={() => { clear(); setDeleteTarget({ kind: 'daily', group, removed: [] }); }} aria-label={`Xóa: ${group.name}`} title="Xóa theo dõi" className={`${iconButton} hover:text-red-600`}><Trash2 className="h-4 w-4" /></button></div></div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 text-xs"><span className="inline-flex items-center gap-1 font-medium text-orange-600 dark:text-orange-400"><Flame className="h-4 w-4" /> {streak} ngày liên tiếp</span><span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400"><CalendarDays className="h-4 w-4" /> {dailyDates(group).length} ngày đã thực hiện</span></div>
          <div className="px-4 pt-3"><div className="mb-2 flex items-center justify-between gap-2"><span className="text-xs font-medium text-slate-500 dark:text-slate-400">7 ngày gần đây</span><span className={`inline-flex items-center gap-1 text-xs font-semibold ${done ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>{done && <CheckCircle2 className="h-3.5 w-3.5" />}{done ? 'Đã thực hiện hôm nay' : 'Chưa ghi hôm nay'}</span></div><div className="grid grid-cols-7 gap-1.5">{days.map(date => { const dayDone = dailyDone(group, date); const value = chartMetric ? metricValue(chartMetric, date) : undefined; const target = chartMetric?.target || 1; const percentage = value === undefined ? 0 : Math.max(8, Math.min(100, value / target * 100)); const todayCell = date === today; return <button key={date} type="button" onClick={() => { if (chartMetric) openLog(group, chartMetric, date); else toggleHabit(group, date); }} disabled={saving} aria-label={`${chartMetric ? 'Ghi nhận' : 'Đánh dấu'} ${group.name} ngày ${displayDate(date)}`} aria-pressed={dayDone} title={`${displayDate(date)}${value !== undefined ? ` · ${number(value)} ${chartMetric?.unit}` : dayDone ? ' · Đã thực hiện' : ''}`} className={`relative flex min-w-0 flex-col items-center gap-1 rounded-lg px-0.5 py-1 text-[10px] transition-colors ${todayCell ? 'ring-1 ring-indigo-400 dark:ring-indigo-500' : ''} ${dayDone ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/35 dark:text-indigo-300' : 'bg-slate-50 text-slate-500 hover:bg-slate-100 dark:bg-slate-900/40 dark:text-slate-400 dark:hover:bg-slate-700'}`}><span className="truncate">{format(parseLocalDate(date), 'EE', { locale: vi })}</span><span className="relative flex h-6 w-full items-end justify-center overflow-hidden rounded"><span className="absolute inset-x-1 bottom-0 rounded-t" style={{ height: `${percentage}%`, backgroundColor: color, opacity: 0.25 }} />{dayDone ? <Check className="relative h-3.5 w-3.5" /> : <span className="relative text-slate-400">·</span>}</span><span>{format(parseLocalDate(date), 'dd')}</span></button>; })}</div></div>
          {metrics.length > 0 && <div className="space-y-2 px-4 pt-3">{metrics.map(metric => { const value = metricValue(metric, today); const reached = value !== undefined && metric.target > 0 && value >= metric.target; return <div key={metric.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700"><div className="min-w-0"><p className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200"><BarChart3 className="h-3.5 w-3.5 text-indigo-500" />{value === undefined ? 'Chưa ghi số liệu' : `${number(value)} ${metric.unit}`}</p><p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Mục tiêu: {number(metric.target)} {metric.unit}/ngày{reached ? ' · Đã đạt' : ''}</p></div><div className="flex items-center gap-1"><button type="button" onClick={() => openLog(group, metric)} aria-label={`${value === undefined ? 'Ghi số liệu' : 'Sửa số liệu'}: ${group.name} (${metric.unit})`} className={`${secondary} px-2 py-1 text-xs`}><Pencil className="h-3.5 w-3.5" />{value === undefined ? 'Ghi số liệu' : 'Sửa'}</button>{value === undefined && <button type="button" onClick={() => quickMetric(group, metric)} disabled={saving} aria-label={`Ghi nhanh mục tiêu: ${group.name} (${metric.unit})`} title="Ghi nhanh bằng mục tiêu hôm nay" className={`${iconButton} p-1.5`}><CheckCircle2 className="h-4 w-4" /></button>}</div></div>; })}</div>}
          {group.habits.length > 0 && <div className="px-4 pt-3"><button type="button" onClick={() => toggleHabit(group, today)} disabled={saving} aria-label={`${checked ? 'Bỏ đánh dấu' : 'Đánh dấu hôm nay'}: ${group.name}`} className={`flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${checked ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/35 dark:text-emerald-300 dark:hover:bg-emerald-900/45' : 'bg-indigo-600 text-white hover:bg-indigo-700'}`}>{checked ? <CheckCircle2 className="h-4 w-4" /> : <Check className="h-4 w-4" />}{checked ? 'Đã đánh dấu hôm nay' : 'Đánh dấu hôm nay'}</button>{!checked && metrics.some(metric => metricValue(metric, today) !== undefined) && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Đã có số liệu hôm nay; đánh dấu thói quen là tùy chọn.</p>}</div>}
          <div className="mt-auto space-y-2 px-4 pb-4 pt-3">{linked.length > 0 && <div className="flex flex-wrap items-center gap-1"><Link2 className="h-3.5 w-3.5 text-indigo-500" /><span className="text-xs text-slate-500 dark:text-slate-400">Mục tiêu:</span>{linked.slice(0, 2).map(goal => <button key={goal.id} type="button" onClick={() => goToGoal(goal)} className="rounded-md px-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">{goal.title}</button>)}{linked.length > 2 && <span className="text-xs text-slate-500">+{linked.length - 2}</span>}</div>}{group.habits.length + group.activities.length > 1 && <p className="text-[11px] text-slate-500 dark:text-slate-400" title="Các bản ghi cũ vẫn được giữ. Khi sửa một ngày, các bản ghi cùng tên và đơn vị được đồng bộ cho ngày đó.">Đã gộp {group.habits.length + group.activities.length} bản ghi cũ · Lịch sử được giữ</p>}</div>
        </article>; })}
      </div>
    </section>}

    {tab === 'goals' && <section className="space-y-4" aria-label="Mục tiêu phát triển"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-900 dark:text-white">Mục tiêu dài hạn</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Giữ cột mốc riêng; mục theo dõi cùng tên hoặc trùng cột mốc sẽ được liên kết.</p></div><button type="button" onClick={() => openGoal()} className={primary}><Plus className="h-4 w-4" /> Tạo mục tiêu</button></div><label className="relative block w-full sm:w-64"><span className="sr-only">Tìm mục tiêu</span><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" /><input type="search" value={goalSearch} onChange={event => setGoalSearch(event.target.value)} placeholder="Tìm mục tiêu hoặc cột mốc…" className={`${field} pl-9`} /></label>
      {!loadG && !filteredGoals.length && <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-600 dark:bg-gray-800"><Target className="mx-auto mb-3 h-8 w-8 text-indigo-400" aria-hidden="true" /><p className="font-semibold text-slate-800 dark:text-white">{goals.length ? 'Không có mục tiêu phù hợp.' : 'Chưa có mục tiêu nào.'}</p><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{goals.length ? 'Thử tìm tên khác hoặc xóa bộ lọc.' : 'Đặt một mục tiêu dài hạn và chia thành các cột mốc nhỏ.'}</p>{goals.length > 0 && <button type="button" onClick={() => setGoalSearch('')} className={`${secondary} mt-4`}>Xóa bộ lọc mục tiêu</button>}</div>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{filteredGoals.map(goal => { const progress = goalProgress(goal); const finished = progress.total > 0 && progress.done === progress.total; const linked = groups.filter(group => relatedGoals(group, [goal]).length > 0); const overdue = goal.deadline && goal.deadline.split('T')[0] < today && !finished; return <article key={goal.id} data-development-goal={goal.id} className={`overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-gray-800 ${finished ? 'border-emerald-300 dark:border-emerald-700' : 'border-slate-200 dark:border-slate-700'}`}><div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4 dark:border-slate-700"><div className="min-w-0"><h3 className="break-words font-bold text-slate-900 dark:text-white">{goal.title}</h3><div className="mt-1 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700 dark:bg-indigo-900/35 dark:text-indigo-300">{goal.category || 'Cá nhân'}</span>{goal.deadline && <span className={`inline-flex items-center gap-1 ${overdue ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}><CalendarDays className="h-3.5 w-3.5" />{overdue ? 'Quá hạn: ' : 'Hạn: '}{displayDate(goal.deadline)}</span>}</div></div><div className="flex shrink-0 items-center gap-1"><span className={`mr-1 text-lg font-bold ${finished ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-400'}`}>{progress.percent}%</span><button type="button" onClick={() => openGoal(goal)} aria-label={`Sửa mục tiêu: ${goal.title}`} className={iconButton}><Pencil className="h-4 w-4" /></button><button type="button" onClick={() => { clear(); setDeleteTarget({ kind: 'goal', goal }); }} aria-label={`Xóa mục tiêu: ${goal.title}`} className={`${iconButton} hover:text-red-600`}><Trash2 className="h-4 w-4" /></button></div></div><div role="progressbar" aria-label={`Tiến độ: ${goal.title}`} aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} className="h-2 bg-slate-100 dark:bg-slate-700"><div className={`h-2 transition-all ${finished ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${progress.percent}%` }} /></div><div className="space-y-2 p-4"><p className="text-xs text-slate-500 dark:text-slate-400">{progress.total ? `${progress.done}/${progress.total} cột mốc hoàn thành` : 'Chưa có cột mốc. Hãy thêm bước nhỏ để bắt đầu.'}</p>{(goal.milestones || []).map((milestone, index) => <label key={milestone.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-700"><input type="checkbox" checked={Boolean(milestone.completed)} disabled={saving} onChange={() => completeMilestone(goal, milestone.id)} aria-label={milestone.title} className="h-4 w-4 accent-indigo-600" /><span className={`text-sm ${milestone.completed ? 'text-slate-400 line-through' : 'text-slate-800 dark:text-slate-200'}`}>{index + 1}. {milestone.title}</span></label>)}<div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-700">{linked.length ? <><Link2 className="h-4 w-4 text-indigo-500" /><span className="text-xs text-slate-500 dark:text-slate-400">Theo dõi:</span>{linked.slice(0, 3).map(group => <button key={group.key} type="button" onClick={() => goToDaily(group)} className="inline-flex items-center gap-1 rounded-md px-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">{group.name}<ArrowRight className="h-3 w-3" /></button>)}</> : <button type="button" onClick={() => openDaily(undefined, { name: goal.title })} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"><Plus className="h-3.5 w-3.5" /> Tạo theo dõi hằng ngày</button>}</div></div></article>; })}</div>
    </section>}

    {dailyModal && <DevelopmentModal key={dailyModal.key || 'new'} title={dailyModal.key ? 'Sửa theo dõi' : 'Thêm theo dõi'} onClose={closeModal}><form onSubmit={saveDaily} className="space-y-4"><DataFeedback mutationError={mutationError} />{notice && <p role="status" className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-700 dark:bg-indigo-900/35 dark:text-indigo-300">{notice}</p>}
      {!dailyModal.key && <div><p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Gợi ý nhanh · Chọn để điền mẫu, không tự tạo trùng</p><div className="flex flex-wrap gap-2">{DEVELOPMENT_PRESETS.map(preset => <button key={preset.name} type="button" onClick={() => choosePreset(preset)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-600 dark:text-slate-200 dark:hover:text-indigo-300">{preset.icon} {preset.name}</button>)}</div></div>}
      <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Tên theo dõi<input value={dailyForm.name} onChange={event => setDailyForm({ ...dailyForm, name: event.target.value })} required maxLength={120} placeholder="Ví dụ: Đọc sách" className={`${field} mt-1`} /></label>
      {editingGroup && developmentNameKey(dailyForm.name) && developmentNameKey(dailyForm.name) !== editingGroup.key && groups.some(group => group.key === developmentNameKey(dailyForm.name)) && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/35 dark:text-amber-300">Tên này đã có. Khi lưu, các mục sẽ được gộp và lịch sử được giữ.</p>}
      <fieldset><legend className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-200">Cách theo dõi</legend><div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700 dark:border-slate-600 dark:text-slate-200"><input type="checkbox" checked={dailyForm.check} disabled={Boolean(editingGroup?.habits.length)} onChange={event => setDailyForm({ ...dailyForm, check: event.target.checked })} className="h-4 w-4 accent-indigo-600" /><CheckCircle2 className="h-4 w-4 text-indigo-500" />Đánh dấu hoàn thành</label><label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700 dark:border-slate-600 dark:text-slate-200"><input type="checkbox" checked={dailyForm.metric} disabled={Boolean(editingGroup?.activities.length)} onChange={event => setDailyForm({ ...dailyForm, metric: event.target.checked })} className="h-4 w-4 accent-indigo-600" /><BarChart3 className="h-4 w-4 text-indigo-500" />Ghi số liệu</label></div>{editingGroup && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Các kiểu đã có được giữ để không mất lịch sử; bạn có thể thêm kiểu còn thiếu.</p>}</fieldset>
      {dailyForm.check && <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Tần suất<select value={dailyForm.frequency} onChange={event => setDailyForm({ ...dailyForm, frequency: event.target.value as 'daily' | 'weekly' })} className={`${field} mt-1`}><option value="daily">Hằng ngày</option><option value="weekly">Hằng tuần</option></select></label>}
      {dailyForm.metric && <div className="space-y-2">{editingMetrics.length > 0 && <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Đơn vị đang chỉnh<select value={dailyForm.metricKey} onChange={event => selectMetric(event.target.value)} className={`${field} mt-1`}>{editingMetrics.map(metric => <option key={metric.key} value={metric.key}>{metric.unit}</option>)}<option value="new">Thêm đơn vị khác…</option></select></label>}<div className="grid grid-cols-2 gap-3"><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Mục tiêu mỗi ngày<input type="number" min="0.01" step="0.01" required value={dailyForm.target} onChange={event => setDailyForm({ ...dailyForm, target: event.target.value })} className={`${field} mt-1`} /></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Đơn vị<input value={dailyForm.unit} disabled={Boolean(selectedMetric)} onChange={event => setDailyForm({ ...dailyForm, unit: event.target.value })} maxLength={30} placeholder="phút, trang, km…" className={`${field} mt-1`} /></label></div>{selectedMetric && <p className="text-xs text-slate-500 dark:text-slate-400">Đơn vị cũ được giữ để không làm sai lịch sử.</p>}</div>}
      <div><p className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-200">Biểu tượng</p><div className="flex flex-wrap gap-1.5">{DEVELOPMENT_ICONS.map(icon => <button key={icon} type="button" aria-label={`Biểu tượng ${icon}`} aria-pressed={dailyForm.icon === icon} onClick={() => setDailyForm({ ...dailyForm, icon })} className={`flex h-8 w-8 items-center justify-center rounded-lg text-lg ${dailyForm.icon === icon ? 'bg-indigo-100 ring-2 ring-indigo-500 dark:bg-indigo-900/45' : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600'}`}>{icon}</button>)}</div><div className="mt-3 flex flex-wrap gap-2" aria-label="Màu theo dõi">{DEVELOPMENT_COLORS.map(color => <button key={color} type="button" aria-label={`Màu ${color}`} aria-pressed={dailyForm.color === color} onClick={() => setDailyForm({ ...dailyForm, color })} className={`h-6 w-6 rounded-full ${dailyForm.color === color ? 'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-slate-800' : ''}`} style={{ backgroundColor: color }} />)}</div></div>
      <div className="flex justify-end gap-2"><button type="button" onClick={closeModal} disabled={saving} className={secondary}>Hủy</button><button type="submit" disabled={saving} className={primary}>{saving ? 'Đang lưu…' : dailyModal.key ? 'Lưu thay đổi' : 'Lưu theo dõi'}</button></div>
    </form></DevelopmentModal>}

    {goalModal && <DevelopmentModal key={goalModal.id || 'new'} title={goalModal.id ? 'Sửa mục tiêu' : 'Tạo mục tiêu'} onClose={closeModal}><form onSubmit={saveGoal} className="space-y-4"><DataFeedback mutationError={mutationError} />{notice && <p role="status" className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-700 dark:bg-indigo-900/35 dark:text-indigo-300">{notice}</p>}<label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Tên mục tiêu<input value={goalForm.title} onChange={event => setGoalForm({ ...goalForm, title: event.target.value })} required maxLength={160} className={`${field} mt-1`} /></label><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Danh mục<select value={goalForm.category} onChange={event => setGoalForm({ ...goalForm, category: event.target.value })} className={`${field} mt-1`}>{[...new Set([...DEVELOPMENT_GOAL_CATEGORIES, goalForm.category].filter(Boolean))].map(category => <option key={category}>{category}</option>)}</select></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Hạn (tùy chọn)<input type="date" value={goalForm.deadline} onChange={event => setGoalForm({ ...goalForm, deadline: event.target.value })} className={`${field} mt-1`} /></label></div><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Các cột mốc<textarea value={goalForm.milestones} onChange={event => setGoalForm({ ...goalForm, milestones: event.target.value })} rows={5} placeholder="Mỗi dòng một cột mốc" className={`${field} mt-1 resize-y`} /></label><p className="text-xs text-slate-500 dark:text-slate-400">Cột mốc có cùng tên với theo dõi hằng ngày sẽ được liên kết tự động.</p><div className="flex justify-end gap-2"><button type="button" onClick={closeModal} disabled={saving} className={secondary}>Hủy</button><button type="submit" disabled={saving} className={primary}>{saving ? 'Đang lưu…' : goalModal.id ? 'Cập nhật mục tiêu' : 'Lưu mục tiêu'}</button></div></form></DevelopmentModal>}

    {logModal && logGroup && logMetric && <DevelopmentModal title={`Ghi nhận ${logGroup.name}`} onClose={closeModal}><form onSubmit={saveLog} className="space-y-4"><DataFeedback mutationError={mutationError} /><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Ngày<input type="date" value={logModal.date} onChange={event => changeLogDate(event.target.value)} required className={`${field} mt-1`} /></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Giá trị ({logMetric.unit})<input type="number" min="0" step="0.01" required value={logModal.value} onChange={event => setLogModal({ ...logModal, value: event.target.value })} placeholder={`Mục tiêu: ${number(logMetric.target)}`} className={`${field} mt-1`} /></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Ghi chú (tùy chọn)<input value={logModal.note} onChange={event => setLogModal({ ...logModal, note: event.target.value })} maxLength={500} className={`${field} mt-1`} /></label>{logGroup.habits.length > 0 && <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-200"><input type="checkbox" checked={logModal.checked} onChange={event => setLogModal({ ...logModal, checked: event.target.checked, checkTouched: true })} className="h-4 w-4 accent-indigo-600" />Đánh dấu thói quen cùng ngày</label>}<p className="text-xs text-slate-500 dark:text-slate-400">Nhập 0 để xóa ghi nhận số liệu của ngày này.{logGroup.habits.length ? ' Đánh dấu thói quen chỉ thay đổi khi bạn chọn hoặc bỏ chọn.' : ''}</p><div className="flex justify-end gap-2"><button type="button" onClick={closeModal} disabled={saving} className={secondary}>Hủy</button><button type="submit" disabled={saving} className={primary}>{saving ? 'Đang lưu…' : 'Lưu ghi nhận'}</button></div></form></DevelopmentModal>}

    {deleteTarget && <DevelopmentModal title={deleteTarget.kind === 'daily' ? `Xóa ${deleteTarget.group.name}?` : `Xóa mục tiêu ${deleteTarget.goal.title}?`} onClose={closeModal} confirm><DataFeedback mutationError={mutationError} /><p className="text-sm text-slate-700 dark:text-slate-200">{deleteTarget.kind === 'daily' ? `Thao tác này xóa ${deleteTarget.group.habits.length + deleteTarget.group.activities.length} bản ghi và toàn bộ lịch sử theo dõi của mục này. Mục tiêu liên quan vẫn được giữ.` : 'Mục tiêu và các cột mốc sẽ bị xóa. Các mục theo dõi hằng ngày vẫn được giữ.'}</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={closeModal} disabled={saving} className={secondary}>Hủy</button><button type="button" onClick={confirmDelete} disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"><Trash2 className="h-4 w-4" />{saving ? 'Đang xóa…' : 'Xóa mục'}</button></div></DevelopmentModal>}
  </div>;
}
