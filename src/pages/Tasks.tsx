import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useInRouterContext, useSearchParams } from 'react-router-dom';
import { useIsMobile } from '../hooks/useIsMobile';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import { Event, Task, type Subtask } from '../types';
import { Plus, Trash2, X, CheckCircle2, Circle, ChevronDown, ChevronRight, Calendar, CalendarClock, LayoutGrid, Table2, Clock, AlertTriangle, ListChecks, Eye, Layers, Edit2, Search, Undo2 } from 'lucide-react';
import { format } from 'date-fns';
import { calendarDate, getDaysFromNow, getLocalDateString, parseLocalDate } from '../utils/date';
import { generateId } from '../utils/storage';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel, type AiApplySelection } from '../components/AiActionPanel';
import { aiSubtaskId, uniqueAiTitles } from '../utils/ai-planning';
import { applyAiCalendarSlots } from '../utils/ai-apply';
import { compareTasks, subtaskIsDone, taskDueLabel, taskIsDone, taskMatchesTime, taskProgress, taskStatusPatch, taskSubtasksPatch, type TaskSort, type TaskTimeFilter } from '../utils/tasks';

const priorityConfig = { low: { label: 'Thấp', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300', dot: 'bg-blue-500', border: 'border-l-blue-500' }, medium: { label: 'Trung bình', color: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300', dot: 'bg-yellow-500', border: 'border-l-yellow-500' }, high: { label: 'Cao', color: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300', dot: 'bg-orange-500', border: 'border-l-orange-500' }, urgent: { label: 'Khẩn cấp', color: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300', dot: 'bg-red-500', border: 'border-l-red-500' } };
const statusConfig = { todo: { label: 'Chờ làm', color: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300', icon: '📋' }, in_progress: { label: 'Đang làm', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300', icon: '🔄' }, review: { label: 'Đang review', color: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300', icon: '👁️' }, done: { label: 'Hoàn thành', color: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300', icon: '✅' } };

type TaskFilter = TaskTimeFilter;
type DetailDraft = Pick<Task, 'title' | 'description' | 'priority' | 'dueDate' | 'category' | 'assignee' | 'estimatedHours'>;
type DeletedTask = { task: Task; token: number; error?: string };
const taskFilters = [{ id: 'today', label: 'Hôm nay' }, { id: 'overdue', label: 'Quá hạn' }, { id: 'upcoming', label: 'Sắp tới' }, { id: 'all', label: 'Tất cả' }] as const;
const detailDraftFor = (task: Task): DetailDraft => ({ title: task.title, description: task.description || '', priority: task.priority || 'medium', dueDate: task.dueDate ? calendarDate(task.dueDate) : '', category: task.category || 'Công việc', assignee: task.assignee || '', estimatedHours: task.estimatedHours ?? 0 });

function TaskRouteSync({ onFilter, onNew }: { onFilter: (value: TaskFilter) => void; onNew: () => void }) {
  const [params] = useSearchParams();
  const filter = params.get('filter'); const newTask = params.get('new');
  useEffect(() => { onFilter(filter === 'today' || filter === 'overdue' || filter === 'upcoming' ? filter : 'all'); }, [filter, onFilter]);
  useEffect(() => { if (newTask === '1') onNew(); }, [newTask, onNew]);
  return null;
}

function TaskDue({ task }: { task: Pick<Task, 'dueDate' | 'completed' | 'status'> }) {
  const due = taskDueLabel(task.dueDate, taskIsDone(task));
  const tone = { overdue: 'text-red-600 dark:text-red-400', today: 'text-amber-700 dark:text-amber-300', future: 'text-indigo-600 dark:text-indigo-300', muted: 'text-gray-500 dark:text-gray-400' }[due.tone];
  return <span title={due.title} className={`inline-flex items-center gap-1 text-xs font-medium ${tone}`}>{due.tone === 'overdue' && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}{due.text}</span>;
}

function TaskProgress({ task, label = 'Tiến độ công việc' }: { task: Pick<Task, 'completed' | 'status' | 'subtasks'>; label?: string }) {
  const progress = taskProgress(task);
  return <div className="space-y-1"><div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} className="h-2 w-20 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700"><div className={`h-2 rounded-full transition-all ${progress.percent === 100 ? 'bg-green-500' : 'bg-indigo-500'}`} style={{ width: `${progress.percent}%` }} /></div><div className="text-[11px] text-gray-500 dark:text-gray-400">{progress.total ? `${progress.completed}/${progress.total} bước · ${progress.percent}%` : progress.percent === 100 ? 'Hoàn thành' : 'Chưa có bước'}</div></div>;
}

export function Tasks() {
  const { user } = useApp();
  const { data: tasks = [], isLoading, addRecord, updateRecord, deleteRecord, error, refetch, mutationError, isSaving } = useTableData<Task>('tasks');
  const { data: events = [], addRecord: addEvent, refetch: refetchEvents } = useTableData<Event>('events');
  
  const [showModal, setShowModal] = useState(false);
  const [expandedTasks, setExpandedTasks] = useState<Set<string>>(new Set());
  const [filterPriority, setFilterPriority] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDue, setQuickDue] = useState<'today' | 'tomorrow' | 'none'>('today');
  const quickInput = useRef<HTMLInputElement>(null);
  const quickBusy = useRef(false);
  const mobile = useIsMobile();
  const inRouter = useInRouterContext();
  const focusQuick = React.useCallback(() => quickInput.current?.focus(), []);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [newSubtask, setNewSubtask] = useState('');
  const [editingTask, setEditingTask] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'board'>('table');
  const [sortBy, setSortBy] = useState<TaskSort>('focus');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [detailTask, setDetailTask] = useState<string | null>(null);
  const [detailDraft, setDetailDraft] = useState<DetailDraft | null>(null);
  const [detailEditing, setDetailEditing] = useState(false);
  const [detailSaving, setDetailSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [deletedTasks, setDeletedTasks] = useState<DeletedTask[]>([]);
  const deletionTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const deletionToken = useRef(0);
  const deleting = useRef(new Set<string>());
  const restoring = useRef(new Set<number>());
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

  // ĐÃ NÂNG CẤP: Form quản lý Subtasks chi tiết
  const [form, setForm] = useState({ 
    title: '', description: '', priority: 'medium' as 'low' | 'medium' | 'high' | 'urgent', 
    dueDate: getLocalDateString(), category: 'Công việc',
    status: 'todo' as 'todo' | 'in_progress' | 'review' | 'done', assignee: '', estimatedHours: 0, 
    subtasks: [] as Subtask[]
  });

  const categories = useMemo(() => Array.from(new Set(tasks.map(t => t.category || 'Khác'))), [tasks]);
  const today = getLocalDateString();
  const tomorrow = calendarDate(getDaysFromNow(1));

  useEffect(() => { if (!feedback) return; const timer = setTimeout(() => setFeedback(''), 4000); return () => clearTimeout(timer); }, [feedback]);
  useEffect(() => () => { deletionTimers.current.forEach(timer => clearTimeout(timer)); }, []);
  useEffect(() => {
    if (!detailTask) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setDetailTask(null); setDetailDraft(null); setDetailEditing(false); } };
    window.addEventListener('keydown', onEscape); return () => window.removeEventListener('keydown', onEscape);
  }, [detailTask]);

  const filtered = useMemo(() => tasks.filter(t => {
    if (filterPriority !== 'all' && t.priority !== filterPriority) return false;
    if (filterStatus !== 'all' && (filterStatus === 'done' ? !taskIsDone(t) : taskIsDone(t) || (t.status || 'todo') !== filterStatus)) return false;
    if (filterCategory !== 'all' && (t.category || 'Khác') !== filterCategory) return false;
    if (!taskMatchesTime(t, taskFilter, today)) return false;
    if (searchQuery && !t.title.toLowerCase().includes(searchQuery.toLowerCase()) && !t.description?.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  }).sort((a, b) => compareTasks(a, b, sortBy, sortOrder, today)), [tasks, filterPriority, filterStatus, filterCategory, searchQuery, sortBy, sortOrder, taskFilter, today]);

  const addQuickTask = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = quickTitle.trim();
    if (!title || quickBusy.current) return;
    quickBusy.current = true;
    const dueDate = quickDue === 'today' ? today : quickDue === 'tomorrow' ? tomorrow : null;
    try {
      const saved = await addRecord({ title, description: '', priority: 'medium', dueDate, category: 'Công việc', status: 'todo', completed: false, createdAt: new Date().toISOString(), subtasks: [] });
      if (saved) {
        setQuickTitle(''); setFeedback('Đã thêm công việc.');
        if (taskFilter === 'overdue' || taskFilter === 'today' && quickDue !== 'today' || taskFilter === 'upcoming' && quickDue !== 'tomorrow') setTaskFilter('all');
        quickInput.current?.focus();
      }
    } finally { quickBusy.current = false; }
  };

  const selectStat = (filter: TaskFilter, status = 'all') => {
    setTaskFilter(filter); setFilterStatus(status); setFilterPriority('all'); setFilterCategory('all'); setSearchQuery('');
  };

  const completeTask = (id: string) => {
    const task = tasks.find(t => t.id === id);
    if (task) void updateRecord({ id, data: taskStatusPatch(task, taskIsDone(task) ? 'todo' : 'done') });
  };

  const changeTaskStatus = (id: string, status: Task['status']) => {
    const task = tasks.find(t => t.id === id);
    if (task) void updateRecord({ id, data: taskStatusPatch(task, status) });
  };

  const postponeTask = async (task: Task) => {
    if (taskIsDone(task) || task.dueDate && calendarDate(task.dueDate) === tomorrow) return;
    if (await updateRecord({ id: task.id, data: { dueDate: tomorrow } })) {
      setFeedback('Đã dời công việc sang ngày mai.');
      if (detailDraft) setDetailDraft(previous => previous ? { ...previous, dueDate: tomorrow } : previous);
    }
  };

  const toggleSubtask = (taskId: string, subtaskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    const subtasks = (task.subtasks || []).map(subtask => { if (subtask.id !== subtaskId) return subtask; const completed = !subtaskIsDone(subtask); return { ...subtask, completed, status: completed ? 'done' as const : 'todo' as const }; });
    void updateRecord({ id: taskId, data: taskSubtasksPatch(task, subtasks) });
  };

  const addSubtaskToTask = async (taskId: string) => {
    const title = newSubtask.trim();
    const task = tasks.find(t => t.id === taskId);
    if (!title || !task) return;
    const subtask: Subtask = { id: `s-${generateId()}`, title, completed: false, status: 'todo', priority: 'medium', ...(task.dueDate ? { dueDate: calendarDate(task.dueDate) } : {}) };
    if (await updateRecord({ id: taskId, data: taskSubtasksPatch(task, [...(task.subtasks || []), subtask]) })) setNewSubtask('');
  };

  const deleteSubtaskCtx = (taskId: string, subtaskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (task) void updateRecord({ id: taskId, data: taskSubtasksPatch(task, (task.subtasks || []).filter(subtask => subtask.id !== subtaskId)) });
  };

  const dismissDeleted = (token: number) => {
    const timer = deletionTimers.current.get(token); if (timer) clearTimeout(timer); deletionTimers.current.delete(token);
    setDeletedTasks(previous => previous.filter(item => item.token !== token));
  };
  const deleteTask = async (task: Task) => {
    if (deleting.current.has(task.id)) return;
    deleting.current.add(task.id);
    try {
      if (!await deleteRecord(task.id)) return;
      if (detailTask === task.id) { setDetailTask(null); setDetailEditing(false); setDetailDraft(null); }
      const token = ++deletionToken.current;
      setDeletedTasks(previous => [...previous, { task, token }]);
      deletionTimers.current.set(token, setTimeout(() => dismissDeleted(token), 10_000));
    } finally { deleting.current.delete(task.id); }
  };
  const undoDelete = async (entry: DeletedTask) => {
    if (restoring.current.has(entry.token)) return;
    restoring.current.add(entry.token);
    const timer = deletionTimers.current.get(entry.token); if (timer) clearTimeout(timer); deletionTimers.current.delete(entry.token);
    try {
      if (await addRecord({ ...entry.task })) { dismissDeleted(entry.token); setFeedback('Đã khôi phục công việc.'); }
      else setDeletedTasks(previous => previous.map(item => item.token === entry.token ? { ...item, error: 'Không thể khôi phục. Hãy thử lại.' } : item));
    } finally { restoring.current.delete(entry.token); }
  };

  const toggleExpand = (taskId: string) => setExpandedTasks(prev => { const next = new Set(prev); next.has(taskId) ? next.delete(taskId) : next.add(taskId); return next; });

  const closeModal = () => {
    setForm({ title: '', description: '', priority: 'medium', dueDate: getLocalDateString(), category: 'Công việc', status: 'todo', assignee: '', estimatedHours: 0, subtasks: [] });
    setEditingTaskId(null);
    setShowModal(false);
  };

  const openEditModal = (task: Task) => {
    setForm({
      title: task.title,
      description: task.description || '',
      priority: task.priority || 'medium',
      dueDate: task.dueDate ? calendarDate(task.dueDate) : '',
      category: task.category || 'Công việc',
      status: taskIsDone(task) ? 'done' : task.status || 'todo',
      assignee: task.assignee || '',
      estimatedHours: task.estimatedHours ?? 0,
      subtasks: task.subtasks?.length ? task.subtasks.map(s => ({ ...s })) : []
    });
    setEditingTaskId(task.id);
    setShowModal(true);
  };

  const openTaskDetail = (task: Task) => { setDetailTask(task.id); setDetailDraft(detailDraftFor(task)); setDetailEditing(false); };
  const closeTaskDetail = () => { setDetailTask(null); setDetailDraft(null); setDetailEditing(false); };
  const saveDetail = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!detailTask || !detailDraft?.title.trim() || detailSaving) return;
    setDetailSaving(true);
    try {
      if (await updateRecord({ id: detailTask, data: { ...detailDraft, title: detailDraft.title.trim(), description: detailDraft.description.trim(), dueDate: detailDraft.dueDate || null } })) { setDetailEditing(false); setFeedback('Đã lưu thay đổi công việc.'); }
    } finally { setDetailSaving(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    const existingTask = editingTaskId ? tasks.find(task => task.id === editingTaskId) : undefined;
    const validSubtasks = form.subtasks.filter(subtask => subtask.title.trim()).map((subtask, index) => {
      const existing = existingTask?.subtasks?.find(item => item.id === subtask.id);
      const completed = existing ? subtaskIsDone(existing) : false;
      return { ...existing, ...subtask, id: subtask.id || `s-${generateId()}-${index}`, title: subtask.title.trim(), completed, status: completed ? 'done' as const : existing?.status === 'in_progress' ? 'in_progress' as const : 'todo' as const, priority: subtask.priority || 'medium' as const, dueDate: subtask.dueDate || undefined, startTime: subtask.startTime || undefined, endTime: subtask.endTime || undefined };
    });
    const taskData = { title: form.title.trim(), description: form.description, priority: form.priority, dueDate: form.dueDate || null, category: form.category, assignee: form.assignee, estimatedHours: form.estimatedHours };
    const previousStatus = existingTask ? taskIsDone(existingTask) ? 'done' : existingTask.status || 'todo' : undefined;
    const subtasksChanged = existingTask && JSON.stringify((existingTask.subtasks || []).map(subtask => subtask.id)) !== JSON.stringify(validSubtasks.map(subtask => subtask.id));
    const state = existingTask && subtasksChanged && previousStatus === form.status ? taskSubtasksPatch(existingTask, validSubtasks) : taskStatusPatch({ ...(existingTask || {}), subtasks: validSubtasks }, form.status);
    let saved = false;
    if (editingTaskId) saved = await updateRecord({ id: editingTaskId, data: { ...taskData, ...state } });
    else saved = await addRecord({ ...taskData, ...state, createdAt: new Date().toISOString(), userId: user?.id });
    if (saved) closeModal();
  };

  const applyAi = async (selection: AiApplySelection) => {
    if (selection.action === 'calendar_suggest') return applyAiCalendarSlots(selection.slots || [], events, tasks, addEvent, user?.id, refetchEvents, refetch);
    if (!selection.sourceId || !selection.steps?.length) throw new Error('Hãy chọn công việc và ít nhất một bước nhỏ.');
    const latest = await refetch?.();
    if (latest?.error) throw new Error('Không thể kiểm tra công việc hiện tại. Vui lòng thử lại.');
    const task = (latest?.data || tasks).find(item => item.id === selection.sourceId);
    if (!task) throw new Error('Không tìm thấy công việc đã chọn. Vui lòng tải lại.');
    const steps = uniqueAiTitles(selection.steps, (task.subtasks || []).map(item => item.title));
    if (!steps.length) return 'Các bước đã có trong công việc; không tạo trùng.';
    const subtasks = [...(task.subtasks || []), ...steps.map(title => ({ id: aiSubtaskId(task.id, title), title, completed: false, status: 'todo' as const, priority: 'medium' as const, ...(task.dueDate ? { dueDate: task.dueDate } : {}) }))];
    if (!await updateRecord({ id: task.id, data: taskSubtasksPatch(task, subtasks) })) throw new Error('Không thể lưu bước nhỏ. Vui lòng thử lại.');
    return `Đã thêm ${steps.length} bước nhỏ vào công việc.`;
  };

  if (isLoading) return <div className="p-6 flex justify-center"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>;

  const totalTasks = tasks.length;
  const completedCount = tasks.filter(taskIsDone).length;
  const inProgressCount = tasks.filter(task => !taskIsDone(task) && task.status === 'in_progress').length;
  const overdueCount = tasks.filter(task => taskMatchesTime(task, 'overdue', today)).length;
  const todayCount = tasks.filter(task => taskMatchesTime(task, 'today', today)).length;
  const upcomingCount = tasks.filter(task => taskMatchesTime(task, 'upcoming', today)).length;
  const detailTaskData = detailTask ? tasks.find(t => t.id === detailTask) : null;
  const emptyText = error ? 'Không thể hiển thị công việc. Vui lòng thử lại.' : taskFilter === 'today' ? 'Không có công việc cần làm hôm nay.' : taskFilter === 'overdue' ? 'Không có công việc quá hạn.' : taskFilter === 'upcoming' ? 'Không có công việc sắp tới.' : 'Không có công việc phù hợp.';

  return (
    <div className="p-4 md:p-6 space-y-4 md:space-y-6">
      {inRouter && <TaskRouteSync onFilter={setTaskFilter} onNew={focusQuick} />}
      <DataFeedback error={error} mutationError={mutationError} onRetry={refetch} />
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2"><ListChecks className="w-7 h-7 text-indigo-600" /> Quản lý Công việc</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setShowHeatmap(!showHeatmap)} className={`px-3 py-2 border rounded-lg text-sm transition-all flex items-center gap-1.5 ${showHeatmap ? 'bg-green-50 border-green-300 text-green-700 dark:bg-green-900/30' : 'dark:border-gray-600 dark:text-gray-300'}`}>🔥 Heatmap</button>
          <div className="flex border dark:border-gray-600 rounded-lg overflow-hidden">
            <button onClick={() => setViewMode('table')} className={`px-3 py-2 text-sm flex items-center gap-1 ${viewMode === 'table' ? 'bg-indigo-600 text-white' : 'dark:text-gray-300'}`}><Table2 className="w-4 h-4" /> Bảng</button>
            <button onClick={() => setViewMode('board')} className={`px-3 py-2 text-sm flex items-center gap-1 ${viewMode === 'board' ? 'bg-indigo-600 text-white' : 'dark:text-gray-300'}`}><LayoutGrid className="w-4 h-4" /> Board</button>
          </div>
          <button onClick={() => { setEditingTaskId(null); setForm({...form, subtasks: []}); setShowModal(true); }} className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg"><Plus className="w-5 h-5" /> Thêm việc</button>
        </div>
      </div>

      <form onSubmit={addQuickTask} className="flex flex-wrap gap-2 rounded-xl border border-indigo-200 bg-white p-2 dark:border-indigo-800 dark:bg-gray-800"><div className="relative min-w-[150px] flex-1"><Plus className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-indigo-500" /><input ref={quickInput} aria-label="Thêm công việc nhanh" placeholder="Thêm công việc nhanh… (Enter để lưu)" value={quickTitle} onChange={event => setQuickTitle(event.target.value)} className="w-full rounded-lg border-0 bg-transparent py-2 pl-10 pr-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-indigo-400 dark:text-white" /></div><select aria-label="Hạn công việc nhanh" value={quickDue} onChange={event => setQuickDue(event.target.value as typeof quickDue)} className="max-w-[105px] rounded-lg border border-gray-200 bg-white px-2 py-2 text-xs text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"><option value="today">Hôm nay</option><option value="tomorrow">Ngày mai</option><option value="none">Không hạn</option></select><button type="submit" disabled={isSaving || !quickTitle.trim()} className="shrink-0 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">Thêm</button></form>

      <div className="flex flex-wrap items-center gap-2"><div className="flex gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-800" aria-label="Lọc công việc theo thời gian">{taskFilters.map(item => <button key={item.id} type="button" aria-pressed={taskFilter === item.id} onClick={() => setTaskFilter(item.id)} className={`rounded-lg px-3 py-2 text-sm font-medium ${taskFilter === item.id ? 'bg-white text-indigo-600 shadow-sm dark:bg-gray-700 dark:text-indigo-300' : 'text-gray-600 hover:text-indigo-600 dark:text-gray-300'}`}>{item.label}</button>)}</div><div className="relative min-w-[150px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /><input aria-label="Tìm công việc" placeholder="Tìm công việc..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white" /></div><button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)} className="rounded-lg px-2 py-2 text-sm font-medium text-indigo-600 dark:text-indigo-400">{showFilters ? 'Ẩn bộ lọc' : 'Bộ lọc nâng cao'}</button></div>
      {showFilters && <div className="flex flex-wrap gap-2 text-sm"><select aria-label="Ưu tiên" value={filterPriority} onChange={e => setFilterPriority(e.target.value)} className="border rounded p-2 dark:bg-gray-700 dark:text-white"><option value="all">Tất cả ưu tiên</option>{Object.entries(priorityConfig).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select><select aria-label="Trạng thái" value={filterStatus} onChange={e => setFilterStatus(e.target.value)} className="border rounded p-2 dark:bg-gray-700 dark:text-white"><option value="all">Tất cả trạng thái</option>{Object.entries(statusConfig).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select><select aria-label="Danh mục" value={filterCategory} onChange={e => setFilterCategory(e.target.value)} className="border rounded p-2 dark:bg-gray-700 dark:text-white"><option value="all">Tất cả danh mục</option>{categories.map(category => <option key={category} value={category}>{category}</option>)}</select><select aria-label="Sắp xếp" value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)} className="border rounded p-2 dark:bg-gray-700 dark:text-white"><option value="focus">Quá hạn & hôm nay trước</option><option value="priority">Ưu tiên</option><option value="dueDate">Hạn</option><option value="status">Trạng thái</option><option value="title">Tên</option></select><button onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')} className="border rounded px-3">{sortOrder === 'asc' ? 'Tăng dần' : 'Giảm dần'}</button></div>}
      <AiActionPanel actions={['task_breakdown', 'calendar_suggest']} title="AI cho công việc & lịch" description="Chọn công việc để chia bước nhỏ hoặc chọn khung giờ để lưu vào Lịch. Trùng lịch được kiểm tra trong ứng dụng." secondaryLink={{ to: '/assistant', label: 'Mở trợ lý AI để lập kế hoạch & tạo công việc' }} optionLabel="Chọn công việc (không tự gửi)" options={tasks.map(task => ({ id: task.id, label: task.title, value: task.subtasks?.length ? `Bước hiện có: ${task.subtasks.map(item => item.title).join('; ')}` : task.description || task.title, text: `${task.title}${task.description ? `\n${task.description}` : ''}`, actions: ['task_breakdown', 'calendar_suggest'] }))} textLabel="Công việc hoặc yêu cầu bạn muốn gửi" calendar={{ events, tasks, title: 'Thời gian tập trung' }} onApply={applyAi} />

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label="Thống kê công việc">
        {[
          { label: 'Tổng cộng', value: totalTasks, filter: 'all', status: 'all', icon: <Layers className="w-5 h-5" />, color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-900/30' },
          { label: 'Đang làm', value: inProgressCount, filter: 'all', status: 'in_progress', icon: <Clock className="w-5 h-5" />, color: 'text-blue-600 bg-blue-50 dark:bg-blue-900/30' },
          { label: 'Hoàn thành', value: completedCount, filter: 'all', status: 'done', icon: <CheckCircle2 className="w-5 h-5" />, color: 'text-green-600 bg-green-50 dark:bg-green-900/30' },
          { label: 'Hôm nay', value: todayCount, filter: 'today', status: 'all', icon: <Calendar className="w-5 h-5" />, color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/30' },
          { label: 'Quá hạn', value: overdueCount, filter: 'overdue', status: 'all', icon: <AlertTriangle className="w-5 h-5" />, color: 'text-red-600 bg-red-50 dark:bg-red-900/30' },
          { label: 'Sắp tới', value: upcomingCount, filter: 'upcoming', status: 'all', icon: <CalendarClock className="w-5 h-5" />, color: 'text-violet-600 bg-violet-50 dark:bg-violet-900/30' },
        ].map(stat => {
          const active = stat.filter === taskFilter && stat.status === filterStatus && (stat.filter !== 'all' || stat.status !== 'all' || filterPriority === 'all' && filterCategory === 'all' && !searchQuery);
          return <button key={stat.label} type="button" aria-label={`Lọc thống kê: ${stat.label} (${stat.value})`} aria-pressed={active} onClick={() => selectStat(stat.filter as TaskFilter, stat.status)} className={`rounded-xl border bg-white p-3 text-left shadow-sm transition hover:border-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 dark:bg-gray-800 dark:hover:border-indigo-500 ${active ? 'border-indigo-400 dark:border-indigo-500' : 'border-gray-200 dark:border-gray-700'}`}><div className="mb-1 flex items-center gap-2"><div className={`rounded-lg p-1.5 ${stat.color}`}>{stat.icon}</div></div><div className="text-2xl font-bold text-gray-900 dark:text-white">{stat.value}</div><div className="text-xs text-gray-500 dark:text-gray-400">{stat.label}</div></button>;
        })}
      </div>

      {viewMode === 'table' && mobile && <div className="space-y-3" role="list" aria-label="Công việc trên điện thoại">{filtered.length === 0 ? <p className="rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">{emptyText}</p> : filtered.map(task => {
        const done = taskIsDone(task); const priority = priorityConfig[task.priority] || priorityConfig.medium; const progress = taskProgress(task);
        return <article key={task.id} role="listitem" className={`rounded-xl border border-gray-200 bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-800 ${done ? 'opacity-70' : ''}`}><div className="flex items-start gap-3"><button type="button" aria-label={`${done ? 'Mở lại' : 'Hoàn thành'}: ${task.title}`} onClick={() => completeTask(task.id)} className="mt-0.5 rounded p-1">{done ? <CheckCircle2 className="h-6 w-6 text-emerald-500" /> : <Circle className="h-6 w-6 text-gray-400 hover:text-indigo-500" />}</button><button type="button" onClick={() => openTaskDetail(task)} className="min-w-0 flex-1 text-left"><span className={`block break-words text-sm font-semibold text-gray-900 dark:text-white ${done ? 'line-through' : ''}`}>{task.title}</span><span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"><TaskDue task={task} />{progress.total > 0 && <span className="text-xs text-gray-500 dark:text-gray-400">{progress.completed}/{progress.total} bước · {progress.percent}%</span>}</span></button><button type="button" onClick={() => openEditModal(task)} aria-label={`Sửa: ${task.title}`} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"><Edit2 className="h-4 w-4" /></button></div><div className="mt-2 flex flex-wrap items-center gap-2 pl-10"><span className={`rounded-lg px-2 py-1 text-xs font-medium ${priority.color}`}>{priority.label}</span><select aria-label={`Trạng thái: ${task.title}`} value={done ? 'done' : task.status || 'todo'} onChange={event => changeTaskStatus(task.id, event.target.value as Task['status'])} className="rounded-lg border border-gray-200 bg-transparent px-2 py-1 text-xs text-gray-700 dark:border-gray-600 dark:text-gray-200">{Object.entries(statusConfig).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select><button type="button" onClick={() => void postponeTask(task)} disabled={done || Boolean(task.dueDate && calendarDate(task.dueDate) === tomorrow)} aria-label={`Dời sang ngày mai: ${task.title}`} className="inline-flex items-center gap-1 rounded-lg px-1 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 disabled:opacity-40 dark:text-indigo-300 dark:hover:bg-indigo-900/30"><CalendarClock className="h-4 w-4" /> Ngày mai</button><button type="button" onClick={() => void deleteTask(task)} aria-label={`Xóa: ${task.title}`} className="ml-auto rounded-lg p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30"><Trash2 className="h-4 w-4" /></button></div></article>;
      })}</div>}

      {/* View Table */}
      {viewMode === 'table' && !mobile && (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border dark:border-gray-700 overflow-hidden overflow-x-auto">
          <table className="w-full min-w-[900px]">
            <thead className="bg-gray-50 dark:bg-gray-900/50 border-b dark:border-gray-700">
              <tr>
                <th className="w-10 px-3 py-3"></th><th className="w-10 px-2 py-3"></th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Công việc</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Trạng thái</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Ưu tiên</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Tiến độ</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Hạn chót</th>
                <th className="px-3 py-3 text-center text-xs font-semibold text-gray-500 uppercase">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-gray-700">
              {filtered.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">{emptyText}</td></tr>}
              {filtered.map(task => {
                const isExpanded = expandedTasks.has(task.id);
                const subs = task.subtasks || [];
                const pc = priorityConfig[task.priority] || priorityConfig.medium;
                const isDone = taskIsDone(task);

                return (
                  <React.Fragment key={task.id}>
                    <tr className={`hover:bg-gray-50 dark:hover:bg-gray-700/50 ${isDone ? 'opacity-60' : ''}`}>
                      <td className="px-3 py-3">{subs.length > 0 && <button type="button" onClick={() => toggleExpand(task.id)} aria-label={`${isExpanded ? 'Thu gọn' : 'Mở'} các bước: ${task.title}`} aria-expanded={isExpanded} className="p-1 hover:bg-gray-200 dark:hover:bg-gray-600 rounded">{isExpanded ? <ChevronDown className="w-4 h-4 text-gray-500" /> : <ChevronRight className="w-4 h-4 text-gray-500" />}</button>}</td>
                      <td className="px-2 py-3"><button type="button" onClick={() => completeTask(task.id)} aria-label={`${isDone ? 'Mở lại' : 'Hoàn thành'}: ${task.title}`}>{isDone ? <CheckCircle2 className="w-5 h-5 text-green-500" /> : <Circle className="w-5 h-5 text-gray-300 hover:text-indigo-400" />}</button></td>
                      <td className="px-3 py-3"><button type="button" onClick={() => openTaskDetail(task)} className={`text-left text-sm font-medium hover:text-indigo-600 dark:text-white dark:hover:text-indigo-300 ${isDone ? 'line-through' : ''}`}>{task.title}</button></td>
                      <td className="px-3 py-3"><select aria-label={`Trạng thái: ${task.title}`} value={isDone ? 'done' : task.status || 'todo'} onChange={e => changeTaskStatus(task.id, e.target.value as Task['status'])} className={`px-2 py-1 rounded-lg text-xs font-medium border-0 cursor-pointer ${statusConfig[isDone ? 'done' : task.status || 'todo'].color}`}><option value="todo">📋 Chờ làm</option><option value="in_progress">🔄 Đang làm</option><option value="review">👁️ Đang review</option><option value="done">✅ Hoàn thành</option></select></td>
                      <td className="px-3 py-3"><span className={`px-2 py-1 rounded-lg text-xs font-medium flex w-fit items-center gap-1 ${pc.color}`}><span className={`w-1.5 h-1.5 rounded-full ${pc.dot}`}></span>{pc.label}</span></td>
                      <td className="px-3 py-3"><TaskProgress task={task} /></td>
                      <td className="px-3 py-3"><TaskDue task={task} /></td>
                      <td className="px-3 py-3 text-center"><div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => openTaskDetail(task)} aria-label={`Xem chi tiết: ${task.title}`} className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors" title="Xem chi tiết"><Eye className="w-4 h-4" /></button>
                        <button type="button" onClick={() => openEditModal(task)} aria-label={`Sửa: ${task.title}`} className="p-1.5 text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors" title="Sửa"><Edit2 className="w-4 h-4" /></button>
                        <button type="button" onClick={() => void postponeTask(task)} disabled={isDone || Boolean(task.dueDate && calendarDate(task.dueDate) === tomorrow)} aria-label={`Dời sang ngày mai: ${task.title}`} className="inline-flex items-center gap-1 rounded-lg p-1.5 text-indigo-600 hover:bg-indigo-50 disabled:opacity-40 dark:text-indigo-300 dark:hover:bg-indigo-900/30" title="Dời sang ngày mai"><CalendarClock className="h-4 w-4" /><span className="hidden xl:inline text-xs">Ngày mai</span></button>
                        <button type="button" onClick={() => void deleteTask(task)} aria-label={`Xóa: ${task.title}`} className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors" title="Xóa"><Trash2 className="w-4 h-4" /></button>
                      </div></td>
                    </tr>
                    
                    {/* ĐÃ NÂNG CẤP: Render Subtasks hiển thị độ ưu tiên và thời gian */}
                    {isExpanded && subs.map(sub => (
                      <tr key={sub.id} className="bg-gray-50/70 dark:bg-gray-900/30 hover:bg-indigo-50/50 dark:hover:bg-indigo-900/10 transition-colors">
                        <td className="px-3 py-2 text-center border-r dark:border-gray-700"><div className="w-0.5 h-full bg-gray-300 dark:bg-gray-600 mx-auto"></div></td>
                        <td className="px-2 py-2 text-center">
                          <button type="button" onClick={() => toggleSubtask(task.id, sub.id)} aria-label={`${subtaskIsDone(sub) ? 'Mở lại' : 'Hoàn thành'} bước: ${sub.title}`}>
                            {subtaskIsDone(sub) ? <CheckCircle2 className="w-4 h-4 text-green-500" /> : <Circle className="w-4 h-4 text-gray-400 hover:text-indigo-500" />}
                          </button>
                        </td>
                        <td className="px-3 py-2" colSpan={5}>
                          <div className="flex items-center gap-2">
                            <div className="w-3 border-b-2 border-l-2 border-gray-300 dark:border-gray-600 h-3 rounded-bl -mt-2"></div>
                            <span className={`text-sm ${subtaskIsDone(sub) ? 'line-through text-gray-400' : 'dark:text-gray-300'}`}>{sub.title}</span>
                            {sub.priority && <span className={`ml-2 px-1.5 py-0.5 text-[10px] rounded-full ${(priorityConfig[sub.priority] || priorityConfig.medium).color}`}>{(priorityConfig[sub.priority] || priorityConfig.medium).label}</span>}
                            {(sub.startTime || sub.endTime) && <span className="ml-2 text-[11px] text-gray-500 font-medium bg-white dark:bg-gray-800 px-1.5 py-0.5 rounded border dark:border-gray-600"><Clock className="w-3 h-3 inline mr-1 -mt-0.5"/>{sub.startTime || '00:00'} - {sub.endTime || '23:59'}</span>}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button type="button" onClick={() => deleteSubtaskCtx(task.id, sub.id)} aria-label={`Xóa bước: ${sub.title}`} className="p-1 text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded"><Trash2 className="w-3.5 h-3.5" /></button>
                        </td>
                      </tr>
                    ))}

                    {/* Thêm Subtask Nhanh */}
                    {isExpanded && (
                      <tr className="bg-gray-50/70 dark:bg-gray-900/30">
                        <td className="px-3 py-2 border-r dark:border-gray-700"><div className="w-0.5 h-full bg-gray-300 dark:bg-gray-600 mx-auto"></div></td>
                        <td></td>
                        <td className="px-3 py-2" colSpan={6}>
                          <div className="flex items-center gap-2 max-w-sm pl-4">
                            <Plus className="w-4 h-4 text-gray-400" />
                            <input type="text" value={editingTask === task.id ? newSubtask : ''}
                              onFocus={() => setEditingTask(task.id)}
                              onChange={e => { setEditingTask(task.id); setNewSubtask(e.target.value); }}
                              onKeyDown={e => { if (e.key === 'Enter') addSubtaskToTask(task.id); }}
                              placeholder="Thêm bước... (Enter để lưu)" aria-label={`Thêm bước cho: ${task.title}`}
                              className="flex-1 px-3 py-1.5 text-sm border dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white focus:ring-2 focus:ring-indigo-500 bg-white"
                            />
                            {editingTask === task.id && newSubtask.trim() && (
                              <button onClick={() => addSubtaskToTask(task.id)} className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs">Thêm</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Board View */}
      {viewMode === 'board' && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {(Object.entries(statusConfig)).map(([key, val]) => (
            <div key={key} className="bg-gray-50 dark:bg-gray-900/30 p-3 rounded-xl border dark:border-gray-700">
              <h3 className="font-semibold text-sm mb-3 dark:text-white flex gap-2">{val.icon} {val.label}</h3>
              <div className="space-y-2">
                {filtered.filter(t => (t.status || 'todo') === key).map(task => (
                  <div key={task.id} className={`bg-white dark:bg-gray-800 p-3 rounded-lg border dark:border-gray-700 border-l-3 ${(priorityConfig[task.priority] || priorityConfig.medium).border} group relative`}>
                    <h4 onClick={() => openTaskDetail(task)} className="font-medium text-sm dark:text-white pr-6 cursor-pointer">{task.title}</h4>
                    <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => openEditModal(task)} className="p-1 bg-gray-100 dark:bg-gray-700 rounded text-gray-600 dark:text-gray-300 hover:bg-gray-200"><Edit2 className="w-3 h-3" /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* BẢNG CHI TIẾT CÔNG VIỆC TRƯỢT RA (DETAIL PANEL) */}
      {detailTaskData && (
        <div className="fixed inset-0 bg-black/40 z-50 flex justify-end" onClick={closeTaskDetail}>
          <div role="dialog" aria-modal="true" aria-label="Chi tiết công việc" className="bg-white dark:bg-gray-800 w-full max-w-lg shadow-2xl overflow-y-auto animate-slideInRight" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-white dark:bg-gray-800 border-b dark:border-gray-700 p-4 flex items-center justify-between z-10">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">Chi tiết công việc</h2>
              <div className="flex items-center gap-2"><button type="button" onClick={() => { if (detailEditing) { setDetailDraft(detailDraftFor(detailTaskData)); setDetailEditing(false); } else { setDetailDraft(detailDraftFor(detailTaskData)); setDetailEditing(true); } }} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-900/30"><Edit2 className="h-4 w-4" />{detailEditing ? 'Hủy chỉnh sửa' : 'Sửa chi tiết'}</button><button type="button" onClick={closeTaskDetail} aria-label="Đóng chi tiết công việc" className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><X className="w-5 h-5 text-gray-500" /></button></div>
            </div>
            <div className="p-5 space-y-5">
              <DataFeedback mutationError={mutationError} />
              <div>
                {!detailEditing && <><h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{detailTaskData.title}</h3>{detailTaskData.description && <p className="text-sm text-gray-600 dark:text-gray-400 whitespace-pre-wrap">{detailTaskData.description}</p>}</>}
                {detailEditing && detailDraft && <form onSubmit={saveDetail} className="space-y-3"><label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Tiêu đề<input aria-label="Tiêu đề chi tiết" value={detailDraft.title} onChange={event => setDetailDraft({ ...detailDraft, title: event.target.value })} required className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /></label><label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Mô tả<textarea aria-label="Mô tả chi tiết" value={detailDraft.description} onChange={event => setDetailDraft({ ...detailDraft, description: event.target.value })} rows={3} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /></label><div className="grid grid-cols-2 gap-3"><label className="text-sm font-medium text-gray-700 dark:text-gray-300">Hạn chót<input type="date" aria-label="Hạn chót chi tiết" value={detailDraft.dueDate} onChange={event => setDetailDraft({ ...detailDraft, dueDate: event.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /></label><label className="text-sm font-medium text-gray-700 dark:text-gray-300">Ưu tiên<select aria-label="Ưu tiên chi tiết" value={detailDraft.priority} onChange={event => setDetailDraft({ ...detailDraft, priority: event.target.value as Task['priority'] })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white">{Object.entries(priorityConfig).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select></label><label className="text-sm font-medium text-gray-700 dark:text-gray-300">Danh mục<input aria-label="Danh mục chi tiết" value={detailDraft.category} onChange={event => setDetailDraft({ ...detailDraft, category: event.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /></label><label className="text-sm font-medium text-gray-700 dark:text-gray-300">Người thực hiện<input aria-label="Người thực hiện chi tiết" value={detailDraft.assignee || ''} onChange={event => setDetailDraft({ ...detailDraft, assignee: event.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /></label><label className="text-sm font-medium text-gray-700 dark:text-gray-300">Ước lượng (giờ)<input type="number" min="0" step="0.25" aria-label="Ước lượng chi tiết" value={detailDraft.estimatedHours ?? 0} onChange={event => setDetailDraft({ ...detailDraft, estimatedHours: event.target.value ? Number(event.target.value) : 0 })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /></label></div><button type="submit" disabled={detailSaving || !detailDraft.title.trim()} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{detailSaving ? 'Đang lưu…' : 'Lưu thay đổi'}</button></form>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-gray-50 dark:bg-gray-900/50 rounded-lg p-3">
                  <div className="text-xs text-gray-500 dark:text-gray-400 mb-1">Trạng thái</div>
                  <select aria-label="Trạng thái chi tiết" value={taskIsDone(detailTaskData) ? 'done' : detailTaskData.status || 'todo'} onChange={e => changeTaskStatus(detailTaskData.id, e.target.value as Task['status'])} className={`w-full px-2 py-1 rounded text-sm font-medium border-0 cursor-pointer ${statusConfig[taskIsDone(detailTaskData) ? 'done' : detailTaskData.status || 'todo'].color}`}>
                    <option value="todo">📋 Chờ làm</option><option value="in_progress">🔄 Đang làm</option><option value="review">👁️ Đang review</option><option value="done">✅ Hoàn thành</option>
                  </select>
                </div>
                <div className="bg-gray-50 dark:bg-gray-900/50 rounded-lg p-3">
                  <div className="text-xs text-gray-500 dark:text-gray-400 mb-1">Hạn chót</div>
                  <div className="flex flex-wrap items-center gap-2"><Calendar className="w-4 h-4 text-gray-500" /><TaskDue task={detailTaskData} /><button type="button" onClick={() => void postponeTask(detailTaskData)} disabled={taskIsDone(detailTaskData) || Boolean(detailTaskData.dueDate && calendarDate(detailTaskData.dueDate) === tomorrow)} aria-label={`Dời sang ngày mai trong chi tiết: ${detailTaskData.title}`} className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50 disabled:opacity-40 dark:text-indigo-300 dark:hover:bg-indigo-900/30"><CalendarClock className="h-3.5 w-3.5" /> Ngày mai</button></div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600 dark:text-gray-300"><span className={`rounded-lg px-2 py-1 font-medium ${(priorityConfig[detailTaskData.priority] || priorityConfig.medium).color}`}>{(priorityConfig[detailTaskData.priority] || priorityConfig.medium).label}</span><span>{detailTaskData.category || 'Khác'}</span>{detailTaskData.assignee && <span>Phụ trách: {detailTaskData.assignee}</span>}{Boolean(detailTaskData.estimatedHours) && <span>{detailTaskData.estimatedHours} giờ</span>}<TaskProgress task={detailTaskData} label="Tiến độ công việc trong chi tiết" /></div>

              {detailTaskData.subtasks && detailTaskData.subtasks.length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                    <ListChecks className="w-4 h-4 text-indigo-600" /> Các bước thực hiện
                  </h4>
                  <div className="space-y-2">
                    {detailTaskData.subtasks.map(sub => (
                      <div key={sub.id} className={`p-3 rounded-lg border ${subtaskIsDone(sub) ? 'bg-green-50 dark:bg-green-900/10 border-green-200' : 'bg-gray-50 dark:bg-gray-900/30 border-gray-200 dark:border-gray-700'}`}>
                        <div className="flex items-start gap-3">
                          <button type="button" onClick={() => toggleSubtask(detailTaskData.id, sub.id)} aria-label={`${subtaskIsDone(sub) ? 'Mở lại' : 'Hoàn thành'} bước trong chi tiết: ${sub.title}`} className="mt-0.5">
                            {subtaskIsDone(sub) ? <CheckCircle2 className="w-5 h-5 text-green-500" /> : <Circle className="w-5 h-5 text-gray-400 hover:text-indigo-500" />}
                          </button>
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                               <span className={`text-sm font-medium ${subtaskIsDone(sub) ? 'line-through text-gray-400' : 'text-gray-800 dark:text-gray-200'}`}>{sub.title}</span>
                               {sub.priority && <span className={`px-1.5 py-0.5 text-[10px] rounded-full ${(priorityConfig[sub.priority] || priorityConfig.medium).color}`}>{(priorityConfig[sub.priority] || priorityConfig.medium).label}</span>}
                            </div>
                            {(sub.startTime || sub.endTime) && (
                               <div className="text-xs text-gray-500 mt-1.5 font-medium flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {sub.dueDate ? format(parseLocalDate(sub.dueDate), 'dd/MM/yyyy') : ''}
                                  {(sub.startTime || sub.endTime) ? ` • ${sub.startTime || '00:00'} - ${sub.endTime || '23:59'}` : ''}
                               </div>
                            )}
                          </div>
                          <button type="button" onClick={() => deleteSubtaskCtx(detailTaskData.id, sub.id)} aria-label={`Xóa bước trong chi tiết: ${sub.title}`} className="p-1 hover:bg-red-100 rounded text-gray-400 hover:text-red-500"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              <div className="mt-4 p-3 bg-gray-50 dark:bg-gray-900/50 rounded-lg border dark:border-gray-700">
                <div className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-2">➕ Thêm bước mới nhanh</div>
                <div className="flex gap-2">
                  <input type="text" value={editingTask === detailTaskData.id ? newSubtask : ''}
                    onFocus={() => setEditingTask(detailTaskData.id)}
                    onChange={e => { setEditingTask(detailTaskData.id); setNewSubtask(e.target.value); }}
                    onKeyDown={e => { if (e.key === 'Enter') addSubtaskToTask(detailTaskData.id); }}
                    placeholder="Tên bước... (Enter để thêm)" aria-label="Thêm bước trong chi tiết"
                    className="flex-1 px-3 py-2 text-sm border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white focus:ring-2 focus:ring-indigo-500" />
                  <button type="button" onClick={() => addSubtaskToTask(detailTaskData.id)} className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium">Thêm</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {(feedback || deletedTasks.length > 0) && <div className="fixed bottom-4 left-4 right-4 z-[60] flex flex-col gap-2 sm:left-auto sm:w-96" aria-live="polite">
        {feedback && <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-medium text-emerald-700 shadow-lg dark:border-emerald-700 dark:bg-gray-800 dark:text-emerald-300"><span>{feedback}</span><button type="button" onClick={() => setFeedback('')} aria-label="Đóng thông báo công việc" className="rounded p-1 hover:bg-emerald-50 dark:hover:bg-emerald-900/30"><X className="h-4 w-4" /></button></div>}
        {deletedTasks.map(entry => <div key={entry.token} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm shadow-lg dark:border-gray-700 dark:bg-gray-800"><span className="min-w-0 flex-1 text-gray-700 dark:text-gray-200"><span className="block truncate" title={entry.task.title}>Đã xóa “{entry.task.title}”.</span>{entry.error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{entry.error}</span>}</span><button type="button" onClick={() => void undoDelete(entry)} className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 font-semibold text-indigo-600 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-900/30"><Undo2 className="h-4 w-4" /> Hoàn tác</button><button type="button" onClick={() => dismissDeleted(entry.token)} aria-label={`Đóng hoàn tác: ${entry.task.title}`} className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"><X className="h-4 w-4" /></button></div>)}
      </div>}

      {/* ĐÃ NÂNG CẤP: Modal Thêm/Sửa CÔNG VIỆC CHÍNH & SUBTASK */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl animate-fadeIn custom-scrollbar">
            <div className="sticky top-0 bg-white dark:bg-gray-800 p-4 border-b dark:border-gray-700 flex justify-between z-10 rounded-t-2xl">
              <h2 className="text-lg font-bold dark:text-white flex items-center gap-2">
                {editingTaskId ? <><Edit2 className="w-5 h-5 text-indigo-600"/> Sửa công việc</> : <><Plus className="w-5 h-5 text-indigo-600"/> Thêm công việc</>}
              </h2>
              <button onClick={closeModal} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><X className="w-5 h-5 text-gray-500" /></button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-5 space-y-5">
              <DataFeedback mutationError={mutationError} />
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tiêu đề *</label>
                <input type="text" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white focus:ring-2 focus:ring-indigo-500 bg-gray-50 dark:bg-gray-800" required placeholder="Nhập tiêu đề công việc..." />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Mô tả chi tiết</label>
                <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white resize-none focus:ring-2 focus:ring-indigo-500 bg-gray-50 dark:bg-gray-800" rows={2} placeholder="Mô tả thêm về công việc này..." />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Danh mục</label>
                  <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className="w-full px-3 py-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white focus:ring-2 focus:ring-indigo-500">
                    <option value="Công việc">💼 Công việc</option>
                    <option value="Học tập">📚 Học tập</option>
                    <option value="Sức khỏe">💪 Sức khỏe</option>
                    <option value="Cá nhân">🏠 Cá nhân</option>
                    <option value="Khác">📌 Khác</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Trạng thái</label>
                  <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as any })} className="w-full px-3 py-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white focus:ring-2 focus:ring-indigo-500">
                    <option value="todo">📋 Chờ làm</option>
                    <option value="in_progress">🔄 Đang làm</option>
                    <option value="review">👁️ Đang review</option>
                    <option value="done">✅ Hoàn thành</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Mức ưu tiên</label>
                <div className="grid grid-cols-4 gap-2">
                  {(Object.keys(priorityConfig) as Array<keyof typeof priorityConfig>).map(p => (
                    <button key={p} type="button" onClick={() => setForm({ ...form, priority: p })} className={`py-2 rounded-lg text-xs font-medium transition-all flex flex-col items-center gap-1 border ${form.priority === p ? priorityConfig[p].color + ' border-transparent ring-2 ring-indigo-500 shadow-sm scale-105' : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>
                      <span className={`w-2 h-2 rounded-full ${priorityConfig[p].dot}`}></span>
                      {priorityConfig[p].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Hạn chót công việc (không bắt buộc)</label>
                  <input type="date" aria-label="Hạn chót công việc" value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })} className="w-full px-3 py-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Người thực hiện</label>
                  <input type="text" value={form.assignee} onChange={e => setForm({ ...form, assignee: e.target.value })} className="w-full px-3 py-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white focus:ring-2 focus:ring-indigo-500" placeholder="VD: Tôi, Anh A..." />
                </div>
              </div>

              {/* ĐÃ NÂNG CẤP: Setup Thời gian và Ưu tiên cho SUBTASK */}
              <div className="pt-2 border-t dark:border-gray-700">
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-3 flex items-center gap-2"><ListChecks className="w-4 h-4 text-indigo-600"/> Các bước thực hiện (Subtasks)</label>
                <div className="space-y-3">
                  {form.subtasks.map((sub, idx) => (
                    <div key={idx} className="flex flex-col gap-2 p-3 bg-gray-50 dark:bg-gray-900/30 border border-gray-200 dark:border-gray-700 rounded-xl transition-all hover:border-indigo-300 dark:hover:border-indigo-500/50 relative group">
                      <button type="button" onClick={() => {
                          const newSubs = form.subtasks.filter((_, i) => i !== idx);
                          setForm({ ...form, subtasks: newSubs });
                        }} className="absolute -top-2 -right-2 p-1 bg-red-100 text-red-600 rounded-full opacity-0 group-hover:opacity-100 transition-opacity shadow-sm"><X className="w-3 h-3" />
                      </button>
                      
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-gray-400 w-5 text-center">{idx + 1}.</span>
                        <input type="text" value={sub.title} onChange={e => {
                          const newSubs = [...form.subtasks];
                          newSubs[idx].title = e.target.value;
                          setForm({ ...form, subtasks: newSubs });
                        }} className="flex-1 px-3 py-2 text-sm border dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white focus:ring-2 focus:ring-indigo-500" placeholder="Tên bước thực hiện..." />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pl-7">
                        <select value={sub.priority || 'medium'} onChange={e => {
                          const newSubs = [...form.subtasks];
                          newSubs[idx].priority = e.target.value as any;
                          setForm({ ...form, subtasks: newSubs });
                        }} className="px-2 py-1.5 text-xs font-medium border dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white focus:ring-2 focus:ring-indigo-500 cursor-pointer">
                          <option value="low">🔵 Ưu tiên Thấp</option>
                          <option value="medium">🟡 Ưu tiên TB</option>
                          <option value="high">🟠 Ưu tiên Cao</option>
                          <option value="urgent">🔴 Khẩn cấp</option>
                        </select>
                        <input type="date" value={sub.dueDate || ''} onChange={e => {
                          const newSubs = [...form.subtasks];
                          newSubs[idx].dueDate = e.target.value;
                          setForm({ ...form, subtasks: newSubs });
                        }} className="px-2 py-1.5 text-xs font-medium border dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white focus:ring-2 focus:ring-indigo-500" title="Ngày thực hiện" />
                        <div className="flex items-center gap-1 bg-white dark:bg-gray-800 border dark:border-gray-600 rounded-lg px-1 focus-within:ring-2 focus-within:ring-indigo-500 overflow-hidden">
                          <input type="time" value={sub.startTime || ''} onChange={e => {
                            const newSubs = [...form.subtasks];
                            newSubs[idx].startTime = e.target.value;
                            setForm({ ...form, subtasks: newSubs });
                          }} className="px-1 py-1.5 text-xs font-medium bg-transparent border-0 dark:text-white outline-none" title="Giờ bắt đầu" />
                          <span className="text-gray-400 font-bold">-</span>
                          <input type="time" value={sub.endTime || ''} onChange={e => {
                            const newSubs = [...form.subtasks];
                            newSubs[idx].endTime = e.target.value;
                            setForm({ ...form, subtasks: newSubs });
                          }} className="px-1 py-1.5 text-xs font-medium bg-transparent border-0 dark:text-white outline-none" title="Giờ kết thúc" />
                        </div>
                      </div>
                    </div>
                  ))}
                  <button type="button" onClick={() => setForm({ ...form, subtasks: [...form.subtasks, { id: '', title: '', completed: false, status: 'todo', priority: 'medium', dueDate: form.dueDate, startTime: '', endTime: '' }] })} className="text-sm text-indigo-600 dark:text-indigo-400 font-medium hover:text-indigo-700 flex items-center gap-1 mt-2 p-2 bg-indigo-50 dark:bg-indigo-900/20 rounded-lg transition-colors w-fit">
                    <Plus className="w-4 h-4" /> Thêm một bước nữa
                  </button>
                </div>
              </div>

              <div className="pt-4 mt-4 border-t dark:border-gray-700 flex gap-3 sticky bottom-0 bg-white dark:bg-gray-800 py-2">
                <button type="button" onClick={closeModal} className="flex-1 py-3 border dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-xl font-bold hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">Hủy</button>
                <button type="submit" disabled={isSaving} className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-3 rounded-xl font-bold transition-colors shadow-md disabled:opacity-50">{editingTaskId ? 'Cập nhật công việc' : 'Tạo công việc mới'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
