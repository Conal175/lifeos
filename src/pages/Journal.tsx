import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useIsMobile } from '../hooks/useIsMobile';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import type { Journal, Habit, Activity } from '../types';
import { Plus, Trash2, X, Edit2, Moon, Scale, Heart, Sparkles, LockKeyhole, Search, SlidersHorizontal, BookOpen, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { format } from 'date-fns';
import { vi } from 'date-fns/locale';
import { XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Area, Bar, ComposedChart } from 'recharts';
import { APP_TIME_ZONE, parseLocalDate, todayDate } from '../utils/date';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel } from '../components/AiActionPanel';
import { JOURNAL_MOODS, JOURNAL_PROMPTS, emptyJournalForm, filterJournal, journalChart, journalDay, journalDraftKey, journalFormDirty, journalFormFrom, journalLocked, journalMood, journalStats, journalValidation, readJournalDrafts, validJournalDate, writeJournalDrafts, type JournalDrafts, type JournalFilters, type JournalForm } from '../utils/journal';

const defaultFilters = (): JournalFilters => ({ search: '', date: 'all', mood: 'all', privacy: 'all', sort: 'desc', from: '', to: '' });
const pageSize = 10;
const displayDate = (value: string) => validJournalDate(value) ? format(parseLocalDate(value), 'dd/MM/yyyy') : 'Chọn ngày';
const fieldClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25 dark:border-slate-600 dark:bg-slate-700 dark:text-white';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700';
const primaryClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:opacity-50';

export function JournalPage() {
  const { user } = useApp();
  const [params, setParams] = useSearchParams();
  const { data: journal = [], isLoading: loadJ, addRecord: addJ, updateRecord: updateJ, deleteRecord: deleteJ, error: journalError, mutationError, refetch: retryJournal, isSaving } = useTableData<Journal>('journal');
  const { data: habits = [], isLoading: loadH, updateRecord: updateH, error: habitError, mutationError: habitMutationError, refetch: retryHabits } = useTableData<Habit>('habits');
  const { data: activities = [], isLoading: loadA, updateRecord: updateAct, error: activityError, mutationError: activityMutationError, refetch: retryActivities } = useTableData<Activity>('activities');
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<JournalForm>(emptyJournalForm);
  const [baseline, setBaseline] = useState<JournalForm>(emptyJournalForm);
  const [drafts, setDrafts] = useState<JournalDrafts>(() => readJournalDrafts(user?.id));
  const draftsRef = useRef(drafts);
  const activeDraftKey = useRef('new');
  const [draftNotice, setDraftNotice] = useState('');
  const [draftError, setDraftError] = useState('');
  const [formError, setFormError] = useState('');
  const [closePrompt, setClosePrompt] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Journal | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [filters, setFilters] = useState<JournalFilters>(() => { const date = params.get('date'); return date && validJournalDate(date) ? { ...defaultFilters(), date: 'custom', from: date, to: date } : defaultFilters(); });
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [journalAiText, setJournalAiText] = useState('');
  const [journalAiToken, setJournalAiToken] = useState(0);
  const [editorSelection, setEditorSelection] = useState('');
  const [entrySelection, setEntrySelection] = useState<{ id: string; text: string } | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const deleteDialog = useRef<HTMLDivElement>(null);
  const closeDialog = useRef<HTMLDivElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const aiPanel = useRef<HTMLDivElement>(null);
  const writeButton = useRef<HTMLButtonElement>(null);
  const pendingNavigation = useRef<HTMLAnchorElement | null>(null);
  const allowNavigation = useRef(false);
  const mobile = useIsMobile();
  const dirty = journalFormDirty(form, baseline);
  const filterActive = Boolean(filters.search.trim() || filters.date !== 'all' || filters.mood !== 'all' || filters.privacy !== 'all');
  const filteredEntries = useMemo(() => filterJournal(journal, filters), [journal, filters]);
  const chartData = useMemo(() => journalChart(journal), [journal]);
  const stats = useMemo(() => journalStats(journal), [journal]);
  const today = useMemo(() => todayDate(), []);
  const todayKey = format(today, 'yyyy-MM-dd');
  const dayCounts = useMemo(() => { const counts = new Map<string, number>(); journal.forEach(entry => { const day = journalDay(entry.date); counts.set(day, (counts.get(day) || 0) + 1); }); return counts; }, [journal]);
  const draftKeys = Object.keys(drafts);

  useEffect(() => {
    const next = readJournalDrafts(user?.id); draftsRef.current = next; setDrafts(next); setDraftError(''); setDraftNotice(''); setClosePrompt(false); setDeleteTarget(null); setShowModal(false); setEditId(null); setForm(emptyJournalForm()); setBaseline(emptyJournalForm());
  }, [user?.id]);

  useEffect(() => { setVisibleCount(pageSize); }, [filters]);
  useEffect(() => {
    const date = params.get('date');
    if (date && validJournalDate(date)) setFilters(current => current.date === 'custom' && current.from === date && current.to === date ? current : { ...defaultFilters(), date: 'custom', from: date, to: date });
  }, [params]);

  const persistDrafts = (next: JournalDrafts) => {
    draftsRef.current = next; setDrafts(next);
    if (user?.id && !writeJournalDrafts(user.id, next)) setDraftError('Không thể lưu bản nháp trên thiết bị. Hãy giữ trang mở để không mất nội dung.');
    else setDraftError('');
  };
  const removeDraft = (key: string) => { const next = { ...draftsRef.current }; if (!next[key]) return; delete next[key]; persistDrafts(next); };
  const changeForm = (next: JournalForm) => {
    setForm(next); setFormError('');
    if (journalFormDirty(next, baseline)) {
      const key = activeDraftKey.current; const all = { ...draftsRef.current, [key]: { form: next, savedAt: new Date().toISOString() } };
      persistDrafts(all); setDraftNotice('Đã lưu nháp trên thiết bị');
    } else { removeDraft(activeDraftKey.current); setDraftNotice(''); }
  };
  const openForm = (entry?: Journal, draftKey?: string) => {
    const key = journalDraftKey(entry?.id || draftKey); activeDraftKey.current = key; const draft = draftsRef.current[key];
    const nextBaseline = entry ? journalFormFrom(entry) : emptyJournalForm();
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditId(entry?.id || null); setBaseline(nextBaseline); setForm(draft?.form || nextBaseline); setEditorSelection(''); setJournalAiText(''); setJournalAiToken(0); setFormError(''); setClosePrompt(false); setDraftNotice(draft ? 'Đã khôi phục bản nháp trên thiết bị' : ''); setShowModal(true);
    if (draft && !entry && draftKey && draftKey !== 'new') { setDraftNotice('Đã khôi phục bản nháp để lưu thành bài mới'); }
  };
  const openedFromUrl = useRef<string | null>(null);
  useEffect(() => {
    const id = params.get('entry'); if (!id) { openedFromUrl.current = null; return; } if (loadJ || openedFromUrl.current === id) return;
    const entry = journal.find(item => item.id === id); if (entry) { openedFromUrl.current = id; openForm(entry); }
  }, [params, journal, loadJ]);
  const closeEditor = () => { setShowModal(false); setClosePrompt(false); setFormError(''); setEditorSelection(''); setEditId(null); setForm(emptyJournalForm()); setBaseline(emptyJournalForm()); if (params.has('entry')) { const next = new URLSearchParams(params); next.delete('entry'); setParams(next, { replace: true }); } if (previousFocus.current?.isConnected && previousFocus.current !== document.body) previousFocus.current.focus(); else writeButton.current?.focus(); };
  const handleCloseModal = () => { if (isSaving) return; if (dirty) setClosePrompt(true); else closeEditor(); };
  const keepAndClose = () => { closeEditor(); if (pendingNavigation.current) { allowNavigation.current = true; pendingNavigation.current.click(); pendingNavigation.current = null; } };
  const discardAndClose = () => { removeDraft(activeDraftKey.current); setDraftNotice(''); keepAndClose(); };

  useEffect(() => {
    if (!showModal || !dirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const navigation = (event: MouseEvent) => {
      if (allowNavigation.current) { allowNavigation.current = false; return; }
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!anchor || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || anchor.target === '_blank') return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault(); event.stopImmediatePropagation(); pendingNavigation.current = anchor; setClosePrompt(true);
    };
    window.addEventListener('beforeunload', unload); document.addEventListener('click', navigation, true);
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', navigation, true); };
  }, [showModal, dirty]);

  useEffect(() => {
    if (!showModal && !deleteTarget) return;
    const previous = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const focus = window.setTimeout(() => { if (deleteTarget) cancelDelete.current?.focus(); else if (closePrompt) closeDialog.current?.querySelector<HTMLButtonElement>('button')?.focus(); else if (showModal) editor.current?.focus(); }, 0);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); if (deleteTarget) setDeleteTarget(null); else if (closePrompt) setClosePrompt(false); else handleCloseModal(); }
      if (event.key === 'Tab') {
        const root = deleteTarget ? deleteDialog.current : closePrompt ? closeDialog.current : dialog.current;
        const elements = root ? Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary')).filter(item => item.getClientRects().length > 0) : [];
        if (!elements.length) return; const first = elements[0]; const last = elements[elements.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', keydown);
    return () => { window.clearTimeout(focus); window.removeEventListener('keydown', keydown); document.body.style.overflow = previous; };
  }, [showModal, deleteTarget, closePrompt, dirty, isSaving]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault(); if (isSaving) return;
    const validation = journalValidation(form); if (validation) { setFormError(validation); return; }
    const journalData = { date: form.date, content: form.content, mood: form.mood, weight: form.weight ?? null, sleepHours: form.sleepHours ?? null, locked: form.locked };
    const saved = editId ? await updateJ({ id: editId, data: journalData }) : await addJ({ ...journalData, attachments: [] });
    if (saved) { removeDraft(activeDraftKey.current); setDraftNotice(''); closeEditor(); }
    else setFormError('Không thể lưu nhật ký. Nội dung vẫn được giữ trong biểu mẫu và bản nháp.');
  };
  const confirmDelete = async () => {
    if (!deleteTarget || isSaving) return;
    setDeleteError(''); const saved = await deleteJ(deleteTarget.id);
    if (saved) { removeDraft(journalDraftKey(deleteTarget.id)); setDeleteTarget(null); } else setDeleteError('Không thể xóa bài. Bài viết và bản nháp vẫn được giữ. Vui lòng thử lại.');
  };

  const toggleHabitDirectly = (habitId: string, dateStr: string) => {
    const habit = habits.find(item => item.id === habitId); if (!habit || !validJournalDate(dateStr)) return;
    const dates = habit.completedDates.includes(dateStr) ? habit.completedDates.filter(day => day !== dateStr) : [...habit.completedDates, dateStr];
    void updateH({ id: habitId, data: { completedDates: dates } });
  };
  const updateActivityLogDirectly = (actId: string, dateStr: string, valStr: string) => {
    const act = activities.find(item => item.id === actId); if (!act || !validJournalDate(dateStr)) return;
    const value = Number(valStr); const logs = [...act.logs]; const index = logs.findIndex(log => log.date === dateStr);
    if (index >= 0) { if (!Number.isFinite(value) || value <= 0) logs.splice(index, 1); else logs[index] = { ...logs[index], value }; } else if (Number.isFinite(value) && value > 0) logs.push({ date: dateStr, value });
    void updateAct({ id: actId, data: { logs } });
  };
  const selectedEntryText = (entryId: string) => {
    const selection = window.getSelection(); const anchor = selection?.anchorNode; const focus = selection?.focusNode;
    const anchorElement = anchor instanceof Element ? anchor : anchor?.parentElement; const focusElement = focus instanceof Element ? focus : focus?.parentElement;
    return anchorElement?.closest('[data-journal-entry]')?.getAttribute('data-journal-entry') === entryId && focusElement?.closest('[data-journal-entry]')?.getAttribute('data-journal-entry') === entryId ? selection?.toString().trim() || '' : '';
  };
  const rememberEntrySelection = (entryId: string) => { const text = selectedEntryText(entryId); if (text) setEntrySelection({ id: entryId, text }); };
  const askAboutEntry = (entry: Journal) => { if (journalLocked(entry)) return; const selected = selectedEntryText(entry.id) || (entrySelection?.id === entry.id ? entrySelection.text : ''); setJournalAiText(selected); setJournalAiToken(value => value + 1); aiPanel.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); };
  const setFilter = <K extends keyof JournalFilters>(key: K, value: JournalFilters[K]) => setFilters(current => ({ ...current, [key]: value }));
  const clearFilters = () => { setFilters(defaultFilters()); if (params.has('date')) { const next = new URLSearchParams(params); next.delete('date'); setParams(next, { replace: true }); } };

  if (loadJ) return <div className="flex justify-center p-6" role="status" aria-label="Đang tải nhật ký"><div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" /></div>;

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
      <DataFeedback error={journalError || habitError || activityError} mutationError={mutationError || habitMutationError || activityMutationError} onRetry={() => { if (journalError) retryJournal(); if (habitError) retryHabits(); if (activityError) retryActivities(); }} />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div><h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-white"><BookOpen className="h-6 w-6 text-indigo-500" /> Nhật ký cá nhân</h1><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Ghi lại cảm xúc, giấc ngủ, cân nặng và thói quen mỗi ngày.</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Hôm nay: {dayCounts.get(todayKey) ? `${dayCounts.get(todayKey)} bài đã viết` : 'Chưa có bài'} · {format(today, 'dd/MM/yyyy')}</p></div>
        <button ref={writeButton} type="button" onClick={() => openForm()} className={primaryClass}><Plus className="h-5 w-5" /> Viết nhật ký</button>
      </div>

      {draftKeys.length > 0 && <div role="status" className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/35 dark:text-indigo-200"><div className="flex flex-wrap items-center gap-2"><span className="font-semibold">Có {draftKeys.length} bản nháp {draftError ? 'trong phiên này' : 'trên thiết bị'}</span><span className="text-xs">Chỉ tài khoản này; xóa khi đăng xuất. Tránh dùng thiết bị chung để lưu nội dung riêng tư.</span></div><div className="mt-2 flex flex-wrap gap-2">{draftKeys.map(key => <button key={key} type="button" className={buttonClass} onClick={() => openForm(journal.find(entry => entry.id === key), key)}><RotateCcw className="h-4 w-4" />{key === 'new' ? 'Mở bản nháp mới' : `Mở nháp ${displayDate(drafts[key].form.date)}${journal.some(entry => entry.id === key) ? '' : ' (bài mới)'}`}</button>)}</div></div>}
      {draftError && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">{draftError}</div>}

      <section aria-label="Tìm và lọc nhật ký" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(200px,1.6fr)_repeat(3,minmax(140px,1fr))_auto]">
          <label className="relative block"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input aria-label="Tìm nhật ký" placeholder="Tìm nội dung hoặc ngày (có/không dấu)…" value={filters.search} onChange={event => setFilter('search', event.target.value)} className={`${fieldClass} pl-9`} /></label>
          <select aria-label="Khoảng ngày" value={filters.date} onChange={event => setFilter('date', event.target.value as JournalFilters['date'])} className={fieldClass}><option value="all">Tất cả ngày</option><option value="today">Hôm nay</option><option value="week">Tuần này</option><option value="month">Tháng này</option><option value="year">Năm này</option><option value="custom">Chọn khoảng ngày</option></select>
          <select aria-label="Tâm trạng" value={filters.mood} onChange={event => setFilter('mood', event.target.value === 'all' || event.target.value === 'none' ? event.target.value : Number(event.target.value))} className={fieldClass}><option value="all">Tất cả tâm trạng</option><option value="none">Chưa chọn tâm trạng</option>{JOURNAL_MOODS.map(mood => <option key={mood.value} value={mood.value}>{mood.label}</option>)}</select>
          <select aria-label="Quyền riêng tư" value={filters.privacy} onChange={event => setFilter('privacy', event.target.value as JournalFilters['privacy'])} className={fieldClass}><option value="all">Tất cả quyền riêng tư</option><option value="locked">Đã khóa</option><option value="open">Không khóa</option></select>
          <button type="button" className={buttonClass} onClick={() => setFilter('sort', filters.sort === 'desc' ? 'asc' : 'desc')} aria-label={filters.sort === 'desc' ? 'Mới nhất' : 'Cũ nhất'}>{filters.sort === 'desc' ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}{filters.sort === 'desc' ? 'Mới nhất' : 'Cũ nhất'}</button>
        </div>
        {filters.date === 'custom' && <div className="mt-3 flex flex-wrap items-end gap-3"><label className="text-xs font-medium text-slate-600 dark:text-slate-300">Từ ngày<input type="date" aria-label="Từ ngày" value={filters.from} onChange={event => setFilter('from', event.target.value)} className={`${fieldClass} mt-1`} /></label><label className="text-xs font-medium text-slate-600 dark:text-slate-300">Đến ngày<input type="date" aria-label="Đến ngày" value={filters.to} onChange={event => setFilter('to', event.target.value)} className={`${fieldClass} mt-1`} /></label>{filters.from && filters.to && filters.from > filters.to && <p className="text-xs text-red-600 dark:text-red-400" role="alert">Ngày bắt đầu không được sau ngày kết thúc.</p>}</div>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400"><span>{filterActive ? `${filteredEntries.length} kết quả trong ${journal.length} bài` : `${journal.length} bài trong toàn bộ lịch sử`}</span>{filterActive && <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"><SlidersHorizontal className="h-3.5 w-3.5" /> Xóa bộ lọc</button>}</div>
      </section>

      <section aria-label="Bài nhật ký" className="space-y-4">
        {filteredEntries.length === 0 ? <div className="rounded-xl border border-slate-200 bg-white px-4 py-12 text-center dark:border-slate-700 dark:bg-gray-800"><BookOpen className="mx-auto mb-3 h-8 w-8 text-indigo-400" /><p className="font-medium text-slate-700 dark:text-slate-200">{journalError ? 'Không thể hiển thị nhật ký. Vui lòng thử lại.' : filterActive ? 'Không có kết quả phù hợp.' : 'Bạn chưa viết dòng nhật ký nào. Hãy bắt đầu ngay nhé!'}</p><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{filterActive && !journalError ? 'Thử đổi từ khóa hoặc xóa bộ lọc để xem toàn bộ lịch sử.' : ''}</p></div> : filteredEntries.slice(0, visibleCount).map(entry => {
          const day = journalDay(entry.date); const entryDate = parseLocalDate(day); const mood = JOURNAL_MOODS.find(item => item.value === journalMood(entry.mood)); const locked = journalLocked(entry); const content = entry.content || ''; const long = content.length > 320 || content.split('\n').length > 4; const isExpanded = expanded.has(entry.id);
          const completedHabs = habits.filter(item => item.completedDates.includes(day)); const completedActs = activities.map(item => ({ ...item, log: item.logs.find(log => log.date === day) })).filter(item => item.log);
          const count = dayCounts.get(day) || 0;
          return <article key={entry.id} data-journal-entry={entry.id} onMouseUp={() => rememberEntrySelection(entry.id)} onKeyUp={() => rememberEntrySelection(entry.id)} onTouchEnd={() => rememberEntrySelection(entry.id)} className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-colors hover:border-indigo-300 dark:border-slate-700 dark:bg-gray-800 dark:hover:border-indigo-700 md:flex-row">
            <div className="flex w-full flex-shrink-0 flex-row items-center justify-between border-b border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/35 md:w-28 md:flex-col md:justify-center md:border-b-0 md:border-r" style={mood ? { backgroundColor: `${mood.color}15` } : undefined}><div className="text-center"><span className="block text-2xl font-bold text-slate-900 dark:text-white">{format(entryDate, 'd')}</span><span className="block text-xs font-medium uppercase text-slate-500 dark:text-slate-400">{format(entryDate, 'MM/yyyy')}</span></div><div className="text-center"><span className="text-2xl" title={mood?.label || 'Chưa chọn tâm trạng'} aria-label={mood?.label || 'Chưa chọn tâm trạng'}>{mood?.emoji || '—'}</span>{!mood && <span className="block text-[10px] text-slate-500 dark:text-slate-400">Chưa chọn</span>}</div></div>
            <div className="min-w-0 flex-1 p-4 sm:p-5"><div className="mb-3 flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-lg font-bold capitalize text-slate-900 dark:text-white">{format(entryDate, 'EEEE', { locale: vi })}</h3>{count > 1 && <p className="text-xs text-slate-500 dark:text-slate-400">{count} bài trong ngày{entry.createdAt && !Number.isNaN(new Date(entry.createdAt).getTime()) ? ` · ${new Date(entry.createdAt).toLocaleTimeString('vi-VN', { timeZone: APP_TIME_ZONE, hour: '2-digit', minute: '2-digit' })}` : ''}</p>}</div><div className="flex flex-wrap items-center gap-1">{locked ? <span className="inline-flex items-center gap-1 px-1 text-xs text-amber-700 dark:text-amber-300"><LockKeyhole className="h-3.5 w-3.5" />Đã khóa</span> : <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => askAboutEntry(entry)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-900/20"><Sparkles className="h-4 w-4" />Hỏi AI về đoạn</button>}<button type="button" aria-label="Sửa bài viết" title="Sửa bài viết" onClick={() => openForm(entry)} className="rounded-lg p-1.5 hover:bg-amber-50 dark:hover:bg-amber-900/20"><Edit2 className="h-4 w-4 text-amber-500" /></button><button type="button" aria-label="Xóa bài viết" title="Xóa bài viết" onClick={() => { setDeleteTarget(entry); setDeleteError(''); }} className="rounded-lg p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20"><Trash2 className="h-4 w-4 text-red-500" /></button></div></div>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700 dark:text-slate-300">{long && !isExpanded ? `${content.slice(0, 320)}…` : content || 'Chưa có nội dung.'}</p>{long && <button type="button" aria-expanded={isExpanded} onClick={() => setExpanded(current => { const next = new Set(current); if (next.has(entry.id)) next.delete(entry.id); else next.add(entry.id); return next; })} className="mt-2 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">{isExpanded ? 'Thu gọn' : 'Đọc thêm'}</button>}
              {(completedHabs.length > 0 || completedActs.length > 0) && <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">{completedHabs.map(habit => <span key={habit.id} className="inline-flex items-center gap-1 rounded-lg border border-indigo-100 bg-indigo-50 px-2 py-1 text-xs text-indigo-700 dark:border-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300"><span>{habit.icon}</span>{habit.name}</span>)}{completedActs.map(activity => <span key={activity.id} className="inline-flex items-center gap-1 rounded-lg border border-green-100 bg-green-50 px-2 py-1 text-xs text-green-700 dark:border-green-800 dark:bg-green-900/30 dark:text-green-300"><span>{activity.icon}</span>{activity.name} ({activity.log?.value} {activity.unit})</span>)}</div>}
            </div>
          </article>;
        })}
        {filteredEntries.length > visibleCount && <div className="text-center"><button type="button" className={buttonClass} onClick={() => setVisibleCount(count => count + pageSize)}>Hiển thị thêm ({Math.min(visibleCount, filteredEntries.length)}/{filteredEntries.length})</button></div>}
      </section>

      <div className="space-y-4"><details className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800"><summary className="cursor-pointer text-sm font-semibold text-slate-800 dark:text-slate-200">Thống kê & biểu đồ</summary><div className="mt-4 space-y-4"><div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="text-xs text-slate-500 dark:text-slate-400">Tổng bài</div><div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{stats.total}</div></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="text-xs text-slate-500 dark:text-slate-400">Tháng này</div><div className="mt-1 text-xl font-bold text-indigo-600 dark:text-indigo-400">{stats.thisMonth}</div></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"><Heart className="h-3 w-3 text-red-500" /> Tâm trạng TB (tháng)</div><div className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{stats.avgMood === null ? 'Chưa ghi' : stats.avgMood.toFixed(1)}</div></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"><Moon className="h-3 w-3 text-blue-500" /> Ngủ TB (tháng)</div><div className="mt-1 text-lg font-bold text-blue-600 dark:text-blue-400">{stats.avgSleep === null ? 'Chưa ghi' : `${stats.avgSleep.toFixed(1)}h`}</div></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"><Scale className="h-3 w-3 text-purple-500" /> Cân nặng gần nhất</div><div className="mt-1 text-lg font-bold text-purple-600 dark:text-purple-400">{stats.latestWeight === undefined ? 'Chưa ghi' : `${stats.latestWeight}kg`}</div></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="text-xs text-slate-500 dark:text-slate-400">Chuỗi viết (ngày)</div><div className="mt-1 text-xl font-bold text-orange-600 dark:text-orange-400">🔥 {stats.streak}</div></div></div>
        <div><h3 className="font-semibold text-slate-900 dark:text-white">Theo dõi 30 ngày gần nhất</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Ngày thiếu dữ liệu để trống. Nếu có nhiều bài trong ngày, biểu đồ và trung bình tháng tính mỗi ngày một lần, từ các giá trị đã ghi.</p><ResponsiveContainer width="100%" height={220}><ComposedChart data={chartData}><CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.2} /><XAxis dataKey="date" stroke="#6b7280" fontSize={10} tickLine={false} /><YAxis yAxisId="left" domain={[0, 5]} ticks={[0, 1, 2, 3, 4, 5]} stroke="#6b7280" fontSize={10} tickLine={false} /><YAxis yAxisId="right" orientation="right" domain={[0, 24]} ticks={[0, 6, 12, 18, 24]} stroke="#6b7280" fontSize={10} tickLine={false} /><Tooltip filterNull={false} labelFormatter={(_, payload) => payload?.[0]?.payload?.fullDate || ''} formatter={(value, name) => [typeof value === 'number' ? name === 'Giấc ngủ' ? `${value.toFixed(1)} giờ` : value.toFixed(1) : 'Chưa ghi', name]} contentStyle={{ backgroundColor: '#1f2937', border: 'none', borderRadius: '8px', color: '#fff' }} /><Area yAxisId="left" type="monotone" dataKey="mood" name="Tâm trạng" stroke="#6366f1" fill="#6366f1" fillOpacity={0.1} connectNulls={false} /><Bar yAxisId="right" dataKey="sleep" name="Giấc ngủ" fill="#3b82f6" opacity={0.6} radius={[2, 2, 0, 0]} /></ComposedChart></ResponsiveContainer></div></div></details>
        <div ref={aiPanel}><AiActionPanel actions={['journal_reflect']} title="AI cho đoạn nhật ký" description="Chỉ đoạn bạn chủ động chọn hoặc dán được gửi; không gửi nhật ký khóa và không tự sửa nhật ký." triggerLabel="Hỏi AI về đoạn nhật ký" initialText={journalAiText} openToken={journalAiToken} locked={showModal ? form.locked : false} /></div>
      </div>

      {showModal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4" onMouseDown={event => { if (event.target === event.currentTarget) handleCloseModal(); }}>
        <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="journal-editor-title" className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-gray-800">
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden"><div className="flex-1 border-b border-slate-200 p-4 dark:border-slate-700 sm:p-6 lg:overflow-y-auto lg:border-b-0 lg:border-r">
            <div className="mb-5 flex items-center justify-between gap-3"><h2 id="journal-editor-title" className="flex flex-wrap items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">{editId ? 'Sửa nhật ký' : 'Viết nhật ký'}<span className="rounded-full bg-slate-100 px-2 py-0.5 text-sm font-medium text-slate-500 dark:bg-slate-700 dark:text-slate-300">{displayDate(form.date)}</span></h2><button type="button" onClick={handleCloseModal} aria-label="Đóng nhật ký" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"><X className="h-5 w-5" /></button></div>
            <form id="journal-form" noValidate onSubmit={handleSubmit} className="space-y-5"><DataFeedback mutationError={mutationError} />{formError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/35 dark:text-red-300">{formError}</p>}
              <div><label htmlFor="journal-date" className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">Ngày viết</label><input id="journal-date" type="date" value={form.date} onChange={event => changeForm({ ...form, date: event.target.value })} className={fieldClass} required /></div>
              <div><span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">Tâm trạng của bạn</span><div className="flex flex-wrap items-center justify-between gap-1 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-900/50">{JOURNAL_MOODS.map(mood => <button key={mood.value} type="button" aria-label={mood.label} aria-pressed={form.mood === mood.value} onClick={() => changeForm({ ...form, mood: mood.value })} title={mood.label} className={`rounded-xl p-2 text-2xl transition-all sm:text-3xl ${form.mood === mood.value ? 'scale-105 bg-indigo-100 ring-2 ring-indigo-500 dark:bg-indigo-900/50' : 'opacity-60 hover:scale-105 hover:opacity-100'}`}>{mood.emoji}</button>)}<button type="button" aria-pressed={form.mood === null} onClick={() => changeForm({ ...form, mood: null })} className={`rounded-lg px-2 py-1 text-xs font-medium ${form.mood === null ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300' : 'text-slate-500 hover:text-indigo-600 dark:text-slate-400'}`}>Chưa chọn</button></div></div>
              <div><label htmlFor="journal-content" className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">Nội dung nhật ký <span className="text-red-500">*</span></label><textarea ref={editor} id="journal-content" aria-label="Nội dung nhật ký" value={form.content} onChange={event => { changeForm({ ...form, content: event.target.value }); setEditorSelection(''); }} onSelect={event => { const field = event.currentTarget; if (field.selectionStart !== field.selectionEnd) setEditorSelection(field.value.slice(field.selectionStart, field.selectionEnd)); }} className={`${fieldClass} min-h-48 resize-y p-4 leading-relaxed`} placeholder="Hôm nay có điều gì đặc biệt xảy ra với bạn?" required /><div className="mt-2 flex flex-wrap gap-2"><span className="text-xs text-slate-500 dark:text-slate-400">Gợi ý:</span>{JOURNAL_PROMPTS.map(prompt => <button key={prompt.label} type="button" className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-indigo-900/35" onClick={() => changeForm({ ...form, content: form.content ? `${form.content}\n\n${prompt.text}` : prompt.text })}>{prompt.label}</button>)}</div><AiActionPanel actions={['journal_reflect']} title="AI cho đoạn đang chọn" triggerLabel="Hỏi AI về đoạn đã chọn" description="Bôi đen một đoạn trong nhật ký trước; không gửi toàn bộ bài hoặc nhật ký khóa." initialText={editorSelection} locked={form.locked} /></div>
              <details className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><summary className="cursor-pointer text-sm font-medium text-indigo-600 dark:text-indigo-400">Theo dõi sức khỏe & quyền riêng tư</summary><div className="mt-3 grid grid-cols-2 gap-3"><label className="text-xs font-medium text-slate-500 dark:text-slate-400">Giấc ngủ (giờ)<input type="number" aria-label="Giấc ngủ (giờ)" placeholder="VD: 7.5" min="0" max="24" step="0.01" value={form.sleepHours ?? ''} onChange={event => changeForm({ ...form, sleepHours: event.target.value === '' ? undefined : Number(event.target.value) })} className={`${fieldClass} mt-1`} /></label><label className="text-xs font-medium text-slate-500 dark:text-slate-400">Cân nặng (kg)<input type="number" aria-label="Cân nặng (kg)" placeholder="VD: 65" min="0.01" max="999.99" step="0.01" value={form.weight ?? ''} onChange={event => changeForm({ ...form, weight: event.target.value === '' ? undefined : Number(event.target.value) })} className={`${fieldClass} mt-1`} /></label></div><label className="mt-3 flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300"><input type="checkbox" aria-label="Khóa nhật ký (không gửi AI)" checked={form.locked} onChange={event => { changeForm({ ...form, locked: event.target.checked }); if (event.target.checked) setEditorSelection(''); }} className="mt-1 accent-indigo-600" /><span>Khóa nhật ký (không gửi AI)<span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Mặc định khóa trong trang; quyền đọc nhật ký khóa của Trợ lý AI là cài đặt riêng. Đây không phải mã hóa đầu cuối.</span></span></label></details>
            </form>
          </div>

          <div className="flex w-full flex-col bg-slate-50 p-4 dark:bg-slate-900/50 sm:p-6 lg:w-[320px] lg:overflow-y-auto"><h3 className="mb-4 flex items-center gap-2 font-bold text-slate-900 dark:text-white"><Sparkles className="h-5 w-5 text-amber-500" /> Theo dõi {validJournalDate(form.date) ? format(parseLocalDate(form.date), 'dd/MM') : 'ngày đã chọn'}</h3><details open={mobile ? undefined : true} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><summary className="cursor-pointer text-sm font-medium text-indigo-600 dark:text-indigo-400">Thói quen & hoạt động (tùy chọn)</summary><div className="mt-3 space-y-5"><div><p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Thói quen cần làm</p>{loadH && <p className="text-xs text-slate-500">Đang tải thói quen…</p>}<div className="space-y-2">{habits.map(habit => { const done = habit.completedDates.includes(form.date); return <label key={habit.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-2.5 text-sm ${done ? 'border-indigo-200 bg-indigo-50 text-indigo-900 dark:border-indigo-800 dark:bg-indigo-900/20 dark:text-indigo-300' : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-gray-800 dark:text-slate-300'}`}><input type="checkbox" checked={done} onChange={() => toggleHabitDirectly(habit.id, form.date)} className="h-4 w-4 accent-indigo-600" /><span>{habit.icon} {habit.name}</span></label>; })}{!habits.length && !loadH && !habitError && <p className="text-xs italic text-slate-400">Chưa có thói quen nào được tạo.</p>}</div></div><div><p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Hoạt động trong ngày</p>{loadA && <p className="text-xs text-slate-500">Đang tải hoạt động…</p>}<div className="space-y-3">{activities.map(activity => { const log = activity.logs.find(item => item.date === form.date); return <div key={activity.id} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-gray-800"><label className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-300">{activity.icon} {activity.name}<input type="number" min={0} step="any" placeholder={`Mục tiêu: ${activity.targetPerDay}`} value={log?.value ?? ''} onChange={event => updateActivityLogDirectly(activity.id, form.date, event.target.value)} className={`${fieldClass} mt-2`} /></label><span className="text-xs text-slate-500 dark:text-slate-400">{activity.unit}</span></div>; })}{!activities.length && !loadA && !activityError && <p className="text-xs italic text-slate-400">Chưa có hoạt động nào được tạo.</p>}</div></div><p className="text-xs text-slate-500 dark:text-slate-400">Thói quen và hoạt động tự lưu riêng trong Phát triển bản thân, không phụ thuộc nút lưu nhật ký.</p></div></details><div className="mt-auto pt-4"><p role="status" className="mb-2 text-xs text-slate-500 dark:text-slate-400">{draftError || draftNotice || (dirty ? 'Có thay đổi chưa lưu' : 'Bản nháp chỉ lưu trên thiết bị; xóa khi đăng xuất.')}</p>{!mobile && <button type="submit" form="journal-form" disabled={isSaving} className={`${primaryClass} w-full py-3`}>{isSaving ? 'Đang lưu…' : 'Lưu & Đóng Nhật ký'}</button>}</div></div>
          </div>
          {mobile && <div className="shrink-0 border-t border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-gray-800"><button type="submit" form="journal-form" disabled={isSaving} className={`${primaryClass} w-full py-3`}>{isSaving ? 'Đang lưu…' : 'Lưu & Đóng Nhật ký'}</button></div>}
          {closePrompt && <div className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-black/45 p-4"><div ref={closeDialog} role="alertdialog" aria-modal="true" aria-labelledby="journal-close-title" className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl dark:bg-gray-800"><h3 id="journal-close-title" className="text-lg font-bold text-slate-900 dark:text-white">Bạn có thay đổi chưa lưu</h3><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Giữ bản nháp để tiếp tục sau hoặc bỏ thay đổi. Bài đã lưu trước đó không bị xóa.</p><div className="mt-4 flex flex-wrap gap-2"><button type="button" autoFocus className={primaryClass} onClick={() => { setClosePrompt(false); pendingNavigation.current = null; }}>Tiếp tục viết</button><button type="button" className={buttonClass} onClick={keepAndClose}>Đóng và giữ nháp</button><button type="button" className="rounded-lg px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/25" onClick={discardAndClose}>Bỏ thay đổi</button></div></div></div>}
        </div>
      </div>}
      {deleteTarget && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"><div ref={deleteDialog} role="alertdialog" aria-modal="true" aria-labelledby="journal-delete-title" className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl dark:bg-gray-800"><h2 id="journal-delete-title" className="text-lg font-bold text-slate-900 dark:text-white">Xóa bài nhật ký?</h2><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Bài ngày {displayDate(journalDay(deleteTarget.date))} sẽ bị xóa vĩnh viễn. Thao tác này không thể hoàn tác.</p><DataFeedback mutationError={mutationError} />{deleteError && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{deleteError}</p>}<div className="mt-4 flex justify-end gap-2"><button ref={cancelDelete} type="button" className={buttonClass} disabled={isSaving} onClick={() => setDeleteTarget(null)}>Hủy</button><button type="button" disabled={isSaving} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50" onClick={confirmDelete}>{isSaving ? 'Đang xóa…' : 'Xóa bài'}</button></div></div></div>}
    </div>
  );
}
