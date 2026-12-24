import { useEffect, useState, useMemo } from 'react';
import { useIsMobile } from '../hooks/useIsMobile';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import { Event, Task } from '../types';
import { Plus, X, ChevronLeft, ChevronRight, CheckCircle, CheckCircle2, Lightbulb, Clock, Coffee, Book, Dumbbell, Music, Code, Users, ShoppingBag, Utensils, Briefcase, Heart, Sparkles, Repeat, ListChecks, Calendar, CalendarDays, Trash2, Circle, MapPin } from 'lucide-react';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isSameDay, startOfWeek, endOfWeek, addMonths, subMonths, addWeeks, subWeeks, addDays, subDays } from 'date-fns';
import { vi } from 'date-fns/locale';
import { calendarDate, parseLocalDate, todayDate } from '../utils/date';
import { DataFeedback } from '../components/DataFeedback';
import { GoogleCalendarSync } from '../components/GoogleCalendarSync';
import { AiActionPanel, type AiApplySelection } from '../components/AiActionPanel';
import { applyAiCalendarSlots } from '../utils/ai-apply';
import { eventDate, eventDayMinutes, eventTime, eventTimeRange, getEventOccurrence, googleMapsUrl } from '../utils/calendar';
import { connectGoogleCalendar, updateGoogleCalendarEvent, deleteGoogleCalendarEvent, respondGoogleCalendarEvent, GoogleCalendarRequestError } from '../lib/google-calendar';
import { GoogleCalendarTools } from '../components/GoogleCalendarTools';
import { EventLocationLink } from '../components/EventLocationLink';
import { GOOGLE_EVENT_COLORS, type GoogleCalendarEventPatch, type GoogleCalendarStatus } from '../../shared/google-calendar';
import { getErrorMessage } from '../utils/errors';
import { fromDbFormat } from '../lib/supabase';

type ViewMode = 'month' | 'week' | 'day';
const eventColors = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308', '#22c55e', '#06b6d4'];

const priorityConfig = { low: { label: 'Thấp', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' }, medium: { label: 'Trung bình', color: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300' }, high: { label: 'Cao', color: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300' }, urgent: { label: 'Khẩn cấp', color: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' } };
const statusConfig = { todo: { label: 'Chờ làm', color: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300', icon: '📋' }, in_progress: { label: 'Đang làm', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300', icon: '🔄' }, review: { label: 'Đang review', color: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300', icon: '👁️' }, done: { label: 'Hoàn thành', color: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300', icon: '✅' } };

const activitySuggestions = [
  { icon: Coffee, name: 'Uống cà phê & lập kế hoạch', duration: 30, timeRange: [6, 9], category: 'productivity', color: '#8b5cf6' },
  { icon: Dumbbell, name: 'Tập thể dục buổi sáng', duration: 60, timeRange: [6, 9], category: 'health', color: '#22c55e' },
  { icon: Book, name: 'Đọc sách 30 phút', duration: 30, timeRange: [6, 9], category: 'learning', color: '#3b82f6' },
  { icon: Code, name: 'Deep work - Tập trung', duration: 120, timeRange: [9, 12], category: 'work', color: '#6366f1' },
  { icon: Briefcase, name: 'Xử lý email', duration: 30, timeRange: [9, 12], category: 'work', color: '#64748b' },
  { icon: Utensils, name: 'Nghỉ trưa & ăn uống', duration: 60, timeRange: [12, 14], category: 'break', color: '#eab308' },
  { icon: Users, name: 'Họp nhóm/Brainstorm', duration: 60, timeRange: [14, 18], category: 'work', color: '#f43f5e' },
  { icon: ShoppingBag, name: 'Đi chợ/Mua sắm', duration: 60, timeRange: [14, 18], category: 'errands', color: '#06b6d4' },
  { icon: Dumbbell, name: 'Tập gym buổi tối', duration: 90, timeRange: [18, 21], category: 'health', color: '#22c55e' },
  { icon: Heart, name: 'Thời gian gia đình', duration: 120, timeRange: [18, 21], category: 'personal', color: '#ec4899' },
  { icon: Music, name: 'Giải trí/Xem phim', duration: 90, timeRange: [21, 23], category: 'relax', color: '#a855f7' },
];

interface FreeTimeSlot { date: Date; startHour: number; endHour: number; duration: number; suggestions: typeof activitySuggestions; }

const HOUR_HEIGHT = 48;
const START_HOUR = 6;
const END_HOUR = 23;
const fullClock = (value: string) => value.length === 5 ? `${value}:00` : value;

export function CalendarPage() {
  const { user } = useApp();
  const { data: events = [], isLoading: l1, addRecord: addEvent, updateRecord: updateEvent, deleteRecord: deleteEvent, error: eventError, mutationError: eventMutationError, refetch: retryEvents, isSaving } = useTableData<Event>('events');
  const { data: tasks = [], isLoading: l2, updateRecord: updateTask, error: taskError, mutationError: taskMutationError, refetch: retryTasks } = useTableData<Task>('tasks');
  const isLoading = l1 || l2;

  const [currentDate, setCurrentDate] = useState(todayDate());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const mobile = useIsMobile();
  const [viewMode, setViewMode] = useState<ViewMode>(() => mobile ? 'day' : 'week');
  const [showModal, setShowModal] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [validationError, setValidationError] = useState('');
  const [googleEvent, setGoogleEvent] = useState<Event | null>(null);
  const [googleStatus, setGoogleStatus] = useState<GoogleCalendarStatus | null>(null);
  const [googleSaving, setGoogleSaving] = useState(false);
  const [googleNotice, setGoogleNotice] = useState('');
  const [hiddenCalendars, setHiddenCalendars] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [confirmGoogleDelete, setConfirmGoogleDelete] = useState(false);
  const [deleteScope, setDeleteScope] = useState<'this' | 'all' | 'future'>('this');
  
  // ĐÃ NÂNG CẤP: State cho Panel xem chi tiết Task
  const [detailTask, setDetailTask] = useState<string | null>(null);
  const detailTaskData = detailTask ? tasks.find(t => t.id === detailTask) : null;
  useEffect(() => { setGoogleEvent(null); setGoogleNotice(''); setValidationError(''); setShowModal(false); setEditingEventId(null); setDetailTask(null); }, [user?.id]);

  const [form, setForm] = useState({ 
    title: '', description: '', startDate: '', startTime: '09:00', endDate: '', endTime: '10:00', color: eventColors[0], allDay: false,
    recurring: '', recurringDays: [] as number[], recurringEndDate: '', calendarId: '', destinationCalendarId: '', location: '', attendees: '', reminder: '', transparency: '', visibility: '', scope: 'this' as 'this' | 'all' | 'future', notifyGuests: false, addConference: false, guestsCanInviteOthers: true, guestsCanModify: false, guestsCanSeeOtherGuests: true, attachments: ''
  });
  const editingGoogle = Boolean(googleEvent && editingEventId === googleEvent.id);
  const writableCalendars = (googleStatus?.calendars || []).filter(calendar => calendar.canEdit !== false && calendar.accessRole !== 'reader' && calendar.accessRole !== 'freeBusyReader');
  const defaultCalendar = writableCalendars.find(calendar => calendar.primary)?.id || writableCalendars.find(calendar => calendar.id === googleStatus?.calendarId)?.id || (googleStatus?.calendarId && !googleStatus.calendars?.length ? googleStatus.calendarId : writableCalendars[0]?.id || '');
  const calendarOptions = writableCalendars.length ? writableCalendars : googleStatus?.calendarId ? [{ id: googleStatus.calendarId, summary: googleStatus.calendarName || 'Lịch chính' }] : [];
  const googleWritable = Boolean(googleStatus?.connected && googleStatus.canEdit === true && (!googleEvent?.googleCalendarId || !googleStatus.calendars?.length || writableCalendars.some(calendar => calendar.id === googleEvent.googleCalendarId)) && googleEvent?.googleAccessRole !== 'reader' && googleEvent?.googleAccessRole !== 'freeBusyReader');

  const navigate = (dir: number) => {
    if (viewMode === 'month') setCurrentDate(dir > 0 ? addMonths(currentDate, 1) : subMonths(currentDate, 1));
    else if (viewMode === 'week') setCurrentDate(dir > 0 ? addWeeks(currentDate, 1) : subWeeks(currentDate, 1));
    else setCurrentDate(dir > 0 ? addDays(currentDate, 1) : subDays(currentDate, 1));
  };

  const weekStart = startOfWeek(currentDate, { weekStartsOn: 1 });
  const calendarDays = eachDayOfInterval({ start: startOfWeek(startOfMonth(currentDate), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(currentDate), { weekStartsOn: 1 }) });
  const weekDays = eachDayOfInterval({ start: weekStart, end: addDays(weekStart, 6) });

  const taskEvents = useMemo(() => {
    const formatted: any[] = [];
    tasks.forEach(t => {
      if (!t.completed && t.dueDate) {
        formatted.push({ id: `task-${t.id}`, title: `✓ ${t.title}`, description: t.description || '', startDate: t.dueDate, endDate: t.dueDate, color: '#6366f1', isTask: true, taskId: t.id });
      }
      if (t.subtasks && t.subtasks.length > 0) {
        t.subtasks.forEach(s => {
          if (!s.completed && s.dueDate) {
             const sStart = s.startTime ? `${s.dueDate}T${s.startTime}` : s.dueDate;
             const sEnd = s.endTime ? `${s.dueDate}T${s.endTime}` : s.dueDate;
             formatted.push({ id: `subtask-${t.id}-${s.id}`, title: `↳ ${s.title} (${t.title})`, description: '', startDate: sStart, endDate: sEnd, color: '#8b5cf6', isTask: true, taskId: t.id });
          }
        });
      }
    });
    return formatted;
  }, [tasks]);

  const allEvents = [...events, ...taskEvents].filter(event => (!event.googleCalendarId || !hiddenCalendars.includes(event.googleCalendarId)) && (!search.trim() || `${event.title} ${event.description || ''} ${event.location || ''}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'))));

  const getEventsForDate = (targetDate: Date) => allEvents.filter(e => getEventOccurrence(e, targetDate));
  const isGoogleAllDay = (event: any) => Boolean(!event.isTask && !event.startDate?.includes('T'));
  const eventTitle = (event: any) => `${event.googleEventId ? `${event.title} · ${event.googleCalendarName || 'Google Calendar'}` : event.title}${event.location ? ` · ${event.location}` : ''}`;
  const isRecurring = (event: any) => Boolean(event.recurring || event.googleRecurringEventId || event.googleRecurrence?.length);
  const visibleDays = viewMode === 'week' ? weekDays : [currentDate];
  const displayStartHour = visibleDays.reduce((start, day) => getEventsForDate(day).reduce((earliest, event) => {
    if (isGoogleAllDay(event)) return earliest;
    const minutes = eventDayMinutes(event, day);
    return minutes ? Math.min(earliest, Math.floor(minutes.start / 60)) : earliest;
  }, start), START_HOUR);
  const displayHours = Array.from({ length: END_HOUR - displayStartHour + 1 }, (_, index) => index + displayStartHour);

  const getEventStyle = (e: any, date: Date) => {
    const minutes = eventDayMinutes(e, date);
    if (!minutes) return { top: '0px', height: '0px' };
    const top = Math.max(0, minutes.start - displayStartHour * 60);
    const bottom = Math.min((END_HOUR + 1) * 60 - displayStartHour * 60, minutes.end - displayStartHour * 60);
    if (bottom < top || top >= (END_HOUR + 1 - displayStartHour) * 60) return { top: '0px', height: '0px' };
    return { top: `${top * HOUR_HEIGHT / 60}px`, height: `${Math.max(20, (bottom - top) * HOUR_HEIGHT / 60)}px` };
  };

  const getBusyHours = (date: Date): Set<number> => {
    const busyHours = new Set<number>();
    getEventsForDate(date).forEach(e => {
      const minutes = eventDayMinutes(e, date);
      if (minutes) for (let hour = Math.floor(minutes.start / 60); hour < Math.ceil(minutes.end / 60); hour++) busyHours.add(hour);
    });
    return busyHours;
  };

  const getFreeTimeSlots = (date: Date): FreeTimeSlot[] => {
    const busyHours = getBusyHours(date);
    const slots: FreeTimeSlot[] = [];
    let slotStart = -1;
    const pushSlot = (end: number) => {
      if (slotStart === -1) return;
      const duration = (end - slotStart) * 60;
      if (duration >= 30) {
        const suggestions = activitySuggestions.filter(a => a.duration <= duration && slotStart >= a.timeRange[0] && slotStart < a.timeRange[1]);
        slots.push({ date, startHour: slotStart, endHour: end, duration, suggestions: suggestions.length > 0 ? suggestions : activitySuggestions.filter(a => a.duration <= duration).slice(0, 3) });
      }
      slotStart = -1;
    };
    for (let h = 7; h < 23; h++) {
      if (!busyHours.has(h)) { if (slotStart === -1) slotStart = h; }
      else pushSlot(h);
    }
    pushSlot(23);
    return slots;
  };

  const weekFreeSlots = useMemo(() => weekDays.map(day => ({ date: day, slots: getFreeTimeSlots(day) })).filter(d => d.slots.length > 0), [weekDays, events, tasks]);
  const totalFreeMinutes = useMemo(() => weekFreeSlots.reduce((total, day) => total + day.slots.reduce((dayTotal, slot) => dayTotal + slot.duration, 0), 0), [weekFreeSlots]);

  const closeModal = () => {
    setForm({ title: '', description: '', startDate: '', startTime: '09:00', endDate: '', endTime: '10:00', color: eventColors[0], allDay: false, recurring: '', recurringDays: [], recurringEndDate: '', calendarId: '', destinationCalendarId: '', location: '', attendees: '', reminder: '', transparency: '', visibility: '', scope: 'this', notifyGuests: false, addConference: false, guestsCanInviteOthers: true, guestsCanModify: false, guestsCanSeeOtherGuests: true, attachments: '' });
    setConfirmGoogleDelete(false); setDeleteScope('this'); setEditingEventId(null); setGoogleEvent(null); setValidationError('');
    setShowModal(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingGoogle && googleEvent) {
      if (googleSaving) return;
      if (!googleEvent.googleEventId) { setValidationError('Sự kiện Google thiếu mã nguồn. Hãy đồng bộ lại lịch.'); return; }
      const originalAllDay = !googleEvent.startDate?.includes('T');
      const scheduleChanged = form.allDay !== originalAllDay || form.startDate !== eventDate(googleEvent.startDate) || form.endDate !== eventDate(googleEvent.endDate || googleEvent.startDate) || !form.allDay && (form.startTime !== eventTime(googleEvent.startDate, '') || form.endTime !== eventTime(googleEvent.endDate, ''));
      if (scheduleChanged && (form.allDay ? (form.endDate || form.startDate) < form.startDate : `${form.endDate || form.startDate}T${fullClock(form.endTime)}` <= `${form.startDate}T${fullClock(form.startTime)}`)) { setValidationError(form.allDay ? 'Ngày kết thúc không được trước ngày bắt đầu.' : 'Thời gian kết thúc phải sau thời gian bắt đầu.'); return; }
      const patch: GoogleCalendarEventPatch = { eventId: googleEvent.googleEventId, ...(googleEvent.googleEtag ? { etag: googleEvent.googleEtag } : {}), ...(googleEvent.googleCalendarId ? { calendarId: googleEvent.googleCalendarId } : {}) };
      if (form.title.trim() !== googleEvent.title) patch.title = form.title.trim();
      if (form.description !== (googleEvent.description || '')) patch.description = form.description;
      if (form.location.trim() !== (googleEvent.location || '').trim()) patch.location = form.location.trim();
      if (form.attendees !== (googleEvent.attendees || []).map(item => item.email).join(', ')) { const emails = form.attendees.split(/[,;\n]/).map(value => value.trim()).filter(Boolean); if (emails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) { setValidationError('Email khách mời không hợp lệ.'); return; } patch.attendees = emails.map(email => (googleEvent.attendees || []).find(item => item.email === email) || { email }); }
      if (form.reminder !== (googleEvent.reminders?.overrides?.[0]?.minutes !== undefined ? String(googleEvent.reminders.overrides[0].minutes) : googleEvent.reminders?.useDefault ? 'default' : '')) patch.reminders = form.reminder === 'default' ? { useDefault: true } : form.reminder ? { useDefault: false, overrides: [{ method: 'popup', minutes: Number(form.reminder) }] } : { useDefault: false, overrides: [] };
      if (form.transparency !== (googleEvent.transparency || '')) patch.transparency = form.transparency ? form.transparency as 'opaque' | 'transparent' : 'opaque';
      if (form.visibility !== (googleEvent.visibility || '')) patch.visibility = form.visibility ? form.visibility as 'default' | 'public' | 'private' | 'confidential' : 'default';
      if (form.color !== googleEvent.color) patch.color = form.color;
      if (form.guestsCanInviteOthers !== (googleEvent.guestsCanInviteOthers ?? true)) patch.guestsCanInviteOthers = form.guestsCanInviteOthers;
      if (form.guestsCanModify !== (googleEvent.guestsCanModify ?? false)) patch.guestsCanModify = form.guestsCanModify;
      if (form.guestsCanSeeOtherGuests !== (googleEvent.guestsCanSeeOtherGuests ?? true)) patch.guestsCanSeeOtherGuests = form.guestsCanSeeOtherGuests;
      if (form.addConference && !googleEvent.googleConferenceLink) patch.addConference = true;
      if (form.destinationCalendarId && form.destinationCalendarId !== googleEvent.googleCalendarId) patch.destinationCalendarId = form.destinationCalendarId;
      if (form.attachments !== (googleEvent.attachments || []).map(item => item.fileUrl).join('\n')) { const urls = form.attachments.split(/\n/).map(value => value.trim()).filter(Boolean); if (urls.some(url => { try { return new URL(url).protocol !== 'https:'; } catch { return true; } })) { setValidationError('Tệp đính kèm phải có URL HTTPS hợp lệ.'); return; } patch.attachments = urls.map(fileUrl => (googleEvent.attachments || []).find(item => item.fileUrl === fileUrl) || { fileUrl }); }
      if (scheduleChanged) { patch.allDay = form.allDay; patch.startDate = form.startDate; patch.endDate = form.endDate || form.startDate; if (!form.allDay) { patch.startTime = form.startTime; patch.endTime = form.endTime; } }
      if (form.scope !== 'this') patch.scope = form.scope;
      if (form.notifyGuests) patch.notifyGuests = true;
      if (form.scope === 'all' && form.recurring !== (googleEvent.recurring || '')) { const value = form.recurring === 'weekly_custom' ? `weekly_custom:${form.recurringDays.join(',')}` : form.recurring; patch.recurring = value ? `${value}${form.recurringEndDate ? `|${form.recurringEndDate}` : ''}` : null; }
      if (Object.keys(patch).every(key => ['eventId', 'etag', 'calendarId', 'scope', 'notifyGuests'].includes(key))) { setValidationError('Không có thay đổi để lưu.'); return; }
      setValidationError(''); setGoogleSaving(true);
      try {
        await updateGoogleCalendarEvent(patch);
        try { await retryEvents(); } catch { /* Google saved; the next sync can reconcile. */ }
        setGoogleNotice('Đã cập nhật sự kiện trên Google Calendar.'); closeModal();
      } catch (reason) {
        setValidationError(getErrorMessage(reason) || 'Không thể cập nhật sự kiện Google. Vui lòng thử lại.');
        if (reason instanceof GoogleCalendarRequestError && reason.code === 'GOOGLE_CALENDAR_EDIT_PERMISSION') setGoogleStatus(previous => previous ? { ...previous, canEdit: false } : previous);
        if (reason instanceof GoogleCalendarRequestError && reason.code === 'GOOGLE_CALENDAR_EVENT_CONFLICT') { try { await retryEvents(); } catch { /* Keep the form and conflict message. */ } }
      } finally { setGoogleSaving(false); }
      return;
    }
    if (form.recurring === 'weekly_custom' && form.recurringDays.length === 0) { setValidationError('Vui lòng chọn ít nhất một thứ trong tuần.'); return; }
    if (form.recurring && form.recurringEndDate && form.recurringEndDate < form.startDate) { setValidationError('Ngày kết thúc lặp phải từ ngày bắt đầu trở đi.'); return; }
    if (form.allDay ? (form.endDate || form.startDate) < form.startDate : `${form.endDate || form.startDate}T${fullClock(form.endTime)}` <= `${form.startDate}T${fullClock(form.startTime)}`) { setValidationError(form.allDay ? 'Ngày kết thúc không được trước ngày bắt đầu.' : 'Thời gian kết thúc phải sau thời gian bắt đầu.'); return; }
    setValidationError('');
    let finalRecurring = form.recurring === 'weekly_custom' ? `weekly_custom:${form.recurringDays.join(',')}` : form.recurring;
    if (finalRecurring && form.recurringEndDate) finalRecurring += `|${form.recurringEndDate}`;
    const emails = form.attendees.split(/[,;\n]/).map(value => value.trim()).filter(Boolean); if (emails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) { setValidationError('Email khách mời không hợp lệ.'); return; }
    const urls = form.attachments.split(/\n/).map(value => value.trim()).filter(Boolean); if (urls.some(url => { try { return new URL(url).protocol !== 'https:'; } catch { return true; } })) { setValidationError('Tệp đính kèm phải có URL HTTPS hợp lệ.'); return; }
    const eventData = { title: form.title, description: form.description, startDate: form.allDay ? form.startDate : `${form.startDate}T${form.startTime}`, endDate: form.allDay ? form.endDate || form.startDate : `${form.endDate || form.startDate}T${form.endTime}`, color: form.color, recurring: finalRecurring || null, userId: user?.id, ...(form.allDay ? { allDay: true } : {}), ...(form.calendarId ? { googleCalendarId: form.calendarId } : {}), ...(form.location.trim() || editingEventId ? { location: form.location.trim() } : {}), ...(emails.length ? { attendees: emails.map(email => ({ email })) } : {}), ...(form.reminder ? { reminders: form.reminder === 'default' ? { useDefault: true } : { useDefault: false, overrides: [{ method: 'popup', minutes: Number(form.reminder) }] } } : {}), ...(form.transparency ? { transparency: form.transparency } : {}), ...(form.visibility ? { visibility: form.visibility } : {}), ...(form.notifyGuests ? { notifyGuests: true } : {}), ...(form.addConference ? { addConference: true } : {}), ...(form.calendarId && !form.guestsCanInviteOthers ? { guestsCanInviteOthers: false } : {}), ...(form.calendarId && form.guestsCanModify ? { guestsCanModify: true } : {}), ...(form.calendarId && !form.guestsCanSeeOtherGuests ? { guestsCanSeeOtherGuests: false } : {}), ...(urls.length ? { attachments: urls.map(fileUrl => ({ fileUrl })) } : {}) };
    const saved = editingEventId ? await updateEvent({ id: editingEventId, data: eventData }) : await addEvent(eventData);
    if (saved) closeModal();
  };

  const openAddModal = (date?: Date, clickHour?: number) => {
    const d = date || todayDate();
    const startH = clickHour !== undefined ? Math.max(displayStartHour, Math.min(clickHour, END_HOUR)) : 9;
    const endH = startH + 1;
    setForm({ title: '', description: '', startDate: calendarDate(d), endDate: calendarDate(d), startTime: `${startH.toString().padStart(2, '0')}:00`, endTime: endH > 23 ? '23:59' : `${endH.toString().padStart(2, '0')}:00`, color: eventColors[0], allDay: false, recurring: '', recurringDays: [d.getDay()], recurringEndDate: '', calendarId: googleStatus?.connected && googleStatus.canEdit ? defaultCalendar : '', destinationCalendarId: '', location: '', attendees: '', reminder: '', transparency: '', visibility: '', scope: 'this', notifyGuests: false, addConference: false, guestsCanInviteOthers: true, guestsCanModify: false, guestsCanSeeOtherGuests: true, attachments: '' });
    setValidationError(''); setGoogleEvent(null); setEditingEventId(null); setShowModal(true);
  };

  const changeStartTime = (value: string) => {
    const toSeconds = (time: string) => { const [hour, minute, second] = time.split(':').map(Number); return hour * 3600 + (minute || 0) * 60 + (second || 0); };
    const previous = toSeconds(form.startTime); const end = toSeconds(form.endTime); const next = toSeconds(value);
    if (!Number.isFinite(next) || form.startDate !== form.endDate) { setForm({ ...form, startTime: value }); return; }
    const duration = end > previous ? end - previous : 3600;
    const target = Math.min(next + duration, 23 * 3600 + 59 * 60 + 59); const seconds = target % 60;
    setForm({ ...form, startTime: value, endTime: `${String(Math.floor(target / 3600)).padStart(2, '0')}:${String(Math.floor(target / 60) % 60).padStart(2, '0')}${seconds ? `:${String(seconds).padStart(2, '0')}` : ''}` });
  };

  const openEditModal = (e: any) => {
    if (e.googleEventId || e.googleReadOnly) { setValidationError(''); setGoogleNotice(''); setConfirmGoogleDelete(false); setDeleteScope('this'); setGoogleEvent(e); setShowModal(false); return; }
    // ĐÃ NÂNG CẤP: NẾU CLICK VÀO TASK/SUBTASK TRÊN LỊCH -> MỞ DETAIL PANEL
    if (e.isTask) {
       setDetailTask(e.taskId);
       return;
    }
    
    const startDate = e.startDate ? eventDate(e.startDate) : calendarDate(todayDate());
    const startTime = eventTime(e.startDate, '09:00');
    const endDate = e.endDate ? eventDate(e.endDate) : startDate;
    const endTime = eventTime(e.endDate, '10:00');
    let recurringType = e.recurring || '';
    let recDays: number[] = [];
    let recEndDate = '';

    if (recurringType.includes('|')) {
      const parts = recurringType.split('|');
      recurringType = parts[0];
      recEndDate = parts[1];
    }
    if (recurringType.startsWith('weekly_custom:')) {
      recDays = recurringType.split(':')[1].split(',').map(Number);
      recurringType = 'weekly_custom';
    }

    setForm({ title: e.title, description: e.description || '', startDate, startTime, endDate, endTime, color: e.color, allDay: !e.startDate?.includes('T'), recurring: recurringType as any, recurringDays: recDays, recurringEndDate: recEndDate, calendarId: '', destinationCalendarId: '', location: e.location || '', attendees: (e.attendees || []).map((item: any) => item.email).join(', '), reminder: e.reminders?.overrides?.[0]?.minutes !== undefined ? String(e.reminders.overrides[0].minutes) : e.reminders?.useDefault ? 'default' : '', transparency: e.transparency || '', visibility: e.visibility || '', scope: 'this', notifyGuests: false, addConference: false, guestsCanInviteOthers: e.guestsCanInviteOthers ?? true, guestsCanModify: e.guestsCanModify ?? false, guestsCanSeeOtherGuests: e.guestsCanSeeOtherGuests ?? true, attachments: (e.attachments || []).map((item: any) => item.fileUrl).join('\n') });
    setEditingEventId(e.id); setGoogleEvent(null); setValidationError('');
    setShowModal(true);
  };

  const openGoogleEdit = () => {
    if (!googleEvent) return;
    const recurrence = googleEvent.recurring || ''; const [rule, until] = recurrence.split('|'); const recurring = rule.startsWith('weekly_custom:') ? 'weekly_custom' : rule; const days = rule.startsWith('weekly_custom:') ? rule.slice(14).split(',').map(Number) : [];
    setForm({ title: googleEvent.title, description: googleEvent.description || '', startDate: eventDate(googleEvent.startDate), endDate: eventDate(googleEvent.endDate || googleEvent.startDate), startTime: eventTime(googleEvent.startDate, '09:00'), endTime: eventTime(googleEvent.endDate, '10:00'), color: googleEvent.color, allDay: !googleEvent.startDate?.includes('T'), recurring, recurringDays: days, recurringEndDate: until || '', calendarId: googleEvent.googleCalendarId || '', destinationCalendarId: '', location: googleEvent.location || '', attendees: (googleEvent.attendees || []).map(item => item.email).join(', '), reminder: googleEvent.reminders?.overrides?.[0]?.minutes !== undefined ? String(googleEvent.reminders.overrides[0].minutes) : googleEvent.reminders?.useDefault ? 'default' : '', transparency: googleEvent.transparency || '', visibility: googleEvent.visibility || '', scope: 'this', notifyGuests: false, addConference: false, guestsCanInviteOthers: googleEvent.guestsCanInviteOthers ?? true, guestsCanModify: googleEvent.guestsCanModify ?? false, guestsCanSeeOtherGuests: googleEvent.guestsCanSeeOtherGuests ?? true, attachments: (googleEvent.attachments || []).map(item => item.fileUrl).join('\n') });
    setEditingEventId(googleEvent.id); setValidationError(''); setShowModal(true);
  };

  const deleteGoogle = async () => {
    if (!googleEvent?.googleEventId || googleSaving) return; setGoogleSaving(true); setValidationError('');
    try { await deleteGoogleCalendarEvent({ eventId: googleEvent.googleEventId, ...(googleEvent.googleCalendarId ? { calendarId: googleEvent.googleCalendarId } : {}), ...(googleEvent.googleEtag ? { etag: googleEvent.googleEtag } : {}), ...(deleteScope !== 'this' ? { scope: deleteScope } : {}) }); try { await retryEvents(); } catch { /* Google already removed it. */ } setGoogleNotice('Đã xóa sự kiện trên Google Calendar.'); setGoogleEvent(null); setConfirmGoogleDelete(false); }
    catch (reason) { setValidationError(getErrorMessage(reason) || 'Không thể xóa sự kiện Google. Vui lòng thử lại.'); }
    finally { setGoogleSaving(false); }
  };

  const respondGoogle = async (responseStatus: 'accepted' | 'declined' | 'tentative') => { if (!googleEvent?.googleEventId || googleSaving) return; setGoogleSaving(true); setValidationError(''); try { await respondGoogleCalendarEvent({ eventId: googleEvent.googleEventId, ...(googleEvent.googleCalendarId ? { calendarId: googleEvent.googleCalendarId } : {}), responseStatus }); try { await retryEvents(); } catch { /* Google saved. */ } setGoogleNotice('Đã gửi phản hồi lời mời trên Google Calendar.'); } catch (reason) { setValidationError(getErrorMessage(reason) || 'Không thể gửi phản hồi lời mời.'); } finally { setGoogleSaving(false); } };

  // Các hàm tương tác trực tiếp với Task ở Detail Panel
  const changeTaskStatus = (id: string, status: 'todo' | 'in_progress' | 'review' | 'done') => {
    const completed = status === 'done';
    updateTask({ id, data: { status, completed, completedAt: completed ? new Date().toISOString() : null } });
  };
  const toggleSubtask = (taskId: string, subtaskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    const subtasks = task.subtasks?.map(s => s.id === subtaskId ? { ...s, completed: !s.completed, status: !s.completed ? 'done' : 'todo' } : s) || [];
    const allDone = subtasks.length > 0 && subtasks.every(s => s.completed);
    const anyProg = subtasks.some(s => s.status === 'in_progress' || s.completed);
    updateTask({ id: taskId, data: { subtasks, status: allDone ? 'done' : anyProg ? 'in_progress' : 'todo', completed: allDone, completedAt: allDone ? new Date().toISOString() : null } });
  };
  const deleteSubtaskCtx = (taskId: string, subtaskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    updateTask({ id: taskId, data: { subtasks: task.subtasks?.filter(s => s.id !== subtaskId) || [] } });
  };

  const applyAi = (selection: AiApplySelection) => applyAiCalendarSlots(selection.slots || [], events, tasks, addEvent, user?.id, retryEvents, retryTasks);

  const today = todayDate();
  const openGoogleCalendar = () => {
    const section = document.getElementById('google-calendar-sync');
    const toggle = section?.querySelector<HTMLButtonElement>('[data-google-toggle]');
    const wasCollapsed = toggle?.getAttribute('aria-expanded') === 'false';
    if (wasCollapsed) toggle?.click();
    section?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    const focus = () => (section?.querySelector<HTMLButtonElement>('[data-google-reauthorize]:not([disabled])') || section?.querySelector<HTMLButtonElement>('button:not([disabled]):not([data-google-toggle])') || toggle)?.focus({ preventScroll: true });
    if (wasCollapsed) window.requestAnimationFrame(focus); else focus();
  };
  const requestGooglePermission = () => { closeModal(); openGoogleCalendar(); window.requestAnimationFrame(() => { const button = document.querySelector<HTMLButtonElement>('[data-google-reauthorize]:not([disabled]), [data-google-connect]:not([disabled])'); if (button) { button.click(); return; } if (googleStatus?.configured) void connectGoogleCalendar().then(result => window.location.assign(result.url)).catch(reason => setValidationError(getErrorMessage(reason) || 'Không thể mở Google để cấp quyền sửa.')); }); };

  return (
    <div className="space-y-4 p-4 sm:space-y-5 sm:p-6">
      <DataFeedback error={eventError || taskError} mutationError={eventMutationError || taskMutationError || (!showModal ? validationError : '')} onRetry={() => { if (eventError) retryEvents(); if (taskError) retryTasks(); }} />
      {googleNotice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{googleNotice}</p>}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">📅 Lịch & Sự kiện</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">{events.length} sự kiện · {taskEvents.length} công việc & bước nhỏ</p>
          <button type="button" onClick={openGoogleCalendar} aria-controls="google-calendar-sync" className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200 dark:hover:bg-indigo-900/50"><CalendarDays className="h-3.5 w-3.5" /> Kết nối / đồng bộ Google</button>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <button onClick={() => setShowSuggestions(!showSuggestions)} className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-colors ${showSuggestions ? 'bg-amber-500 text-white shadow-sm' : 'bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-900/20 dark:text-amber-400'}`}><Lightbulb className="w-5 h-5" /> Gợi ý thời gian rảnh</button>
          <div className="flex border dark:border-gray-600 rounded-lg overflow-hidden bg-white dark:bg-gray-800">
            {(['day', 'week', 'month'] as ViewMode[]).map(v => <button key={v} type="button" aria-pressed={viewMode === v} onClick={() => setViewMode(v)} className={`px-4 py-1.5 text-sm font-medium transition-colors ${viewMode === v ? 'bg-indigo-600 text-white' : 'hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300'}`}>{v === 'day' ? 'Ngày' : v === 'week' ? 'Tuần' : 'Tháng'}</button>)}
          </div>
          <button onClick={() => openAddModal()} className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 transition-colors text-white px-4 py-2 rounded-lg shadow-sm"><Plus className="w-5 h-5" /> Sự kiện</button>
        </div>
      </div>

      <GoogleCalendarSync key={user?.id || 'anonymous'} userId={user?.id} onSynced={retryEvents} onStatusChange={setGoogleStatus} />
      <GoogleCalendarTools key={`tools-${user?.id || 'anonymous'}`} userId={user?.id} status={googleStatus} hidden={hiddenCalendars} onHidden={setHiddenCalendars} search={search} onSearch={setSearch} onStatus={setGoogleStatus} onRefresh={retryEvents} onOpen={row => { const event = fromDbFormat('events', row) as Event; setGoogleEvent(event); setShowModal(false); setValidationError(''); setConfirmGoogleDelete(false); }} />
      {isLoading ? <div className="flex justify-center p-6"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div> : <>
      <AiActionPanel actions={['calendar_suggest']} title="AI cho lịch" description="Khung giờ được kiểm tra với sự kiện, lịch lặp và bước nhỏ có giờ. Chỉ lưu các khung giờ bạn chọn và xác nhận." optionLabel="Chọn sự kiện muốn gửi (tùy chọn)" options={events.map(event => ({ id: event.id, label: event.title, value: `${event.startDate} đến ${event.endDate}${event.recurring ? `; lặp ${event.recurring}` : ''}` }))} calendar={{ events, tasks }} onApply={applyAi} />

      {showSuggestions && (
        <div className="bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20 rounded-xl border border-amber-200 dark:border-amber-800 overflow-hidden animate-fadeIn">
          <div className="p-4 border-b border-amber-200 dark:border-amber-800">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-3"><div className="w-12 h-12 bg-amber-500 rounded-xl flex items-center justify-center"><Lightbulb className="w-6 h-6 text-white" /></div><div><h2 className="text-lg font-bold text-gray-900 dark:text-white">💡 Gợi ý hoạt động</h2><p className="text-sm text-gray-600 dark:text-gray-400">Tuần này bạn rảnh <span className="font-semibold text-amber-600 dark:text-amber-400">{Math.floor(totalFreeMinutes / 60)} giờ {totalFreeMinutes % 60} phút</span></p></div></div>
              <button onClick={() => setShowSuggestions(false)} className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg"><X className="w-5 h-5" /></button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between rounded-xl border bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-4">
        <button onClick={() => navigate(-1)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"><ChevronLeft className="w-5 h-5 dark:text-white" /></button>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
          {viewMode === 'month' && format(currentDate, 'MMMM yyyy', { locale: vi })}
          {viewMode === 'week' && `Tuần ${format(weekStart, 'dd/MM')} - ${format(addDays(weekStart, 6), 'dd/MM')}`}
          {viewMode === 'day' && format(currentDate, "EEEE, dd 'tháng' MM, yyyy", { locale: vi })}
        </h2>
        <div className="flex gap-2">
          <button onClick={() => setCurrentDate(todayDate())} className="px-3 py-1.5 text-sm border dark:border-gray-600 dark:text-white rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors font-medium">Hôm nay</button>
          <button onClick={() => navigate(1)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"><ChevronRight className="w-5 h-5 dark:text-white" /></button>
        </div>
      </div>

      {viewMode === 'month' && (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border dark:border-gray-700 overflow-hidden">
          <div className="grid grid-cols-7 border-b dark:border-gray-700">{['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(d => <div key={d} className="p-2 text-center text-xs font-semibold text-gray-500 sm:p-2.5 sm:text-sm">{d}</div>)}</div>
          <div className="grid grid-cols-7">
            {calendarDays.map((day, i) => {
              const dayEvents = getEventsForDate(day);
              return (
                <div key={i} onClick={() => openAddModal(day)} className={`min-h-[88px] cursor-pointer border-b border-r p-1 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-700/50 sm:min-h-[104px] sm:p-2 ${!isSameMonth(day, currentDate) ? 'bg-gray-50/50 opacity-40 dark:bg-gray-900/50' : ''} ${selectedDate && calendarDate(selectedDate) === calendarDate(day) ? 'ring-2 ring-inset ring-indigo-400' : ''}`}>
                  <div className="mb-1 flex justify-between sm:mb-1.5"><button type="button" aria-label={`Xem ngày ${format(day, 'dd/MM/yyyy')}`} onClick={event => { event.stopPropagation(); setSelectedDate(day); setCurrentDate(day); setViewMode('day'); }} className={`flex h-6 w-6 items-center justify-center rounded-full text-sm font-medium sm:h-7 sm:w-7 ${isSameDay(day, today) ? 'bg-indigo-600 text-white' : 'hover:bg-indigo-100 dark:text-white dark:hover:bg-indigo-900/30'}`}>{format(day, 'd')}</button></div>
                  <div className="space-y-1">
                    {dayEvents.slice(0, 4).map(e => (
                      <div key={e.id} onClick={(ev) => { ev.stopPropagation(); openEditModal(e); }} className="flex min-w-0 cursor-pointer items-center gap-0.5 rounded px-1 py-0.5 text-[11px] text-white shadow-sm transition-all hover:brightness-90 sm:px-1.5" style={{ backgroundColor: e.color }} title={eventTitle(e)}>
                        {isRecurring(e) && <Repeat className="h-2.5 w-2.5 shrink-0 opacity-80" />}
                        {e.googleEventId && <CalendarDays className="h-2.5 w-2.5 shrink-0 opacity-90" />}
                        {(e as any).isTask && <CheckCircle className="h-3 w-3 shrink-0 opacity-80" />}
                        <span className="min-w-0 flex-1 truncate">{e.title}</span>
                        <EventLocationLink location={e.location} className="shrink-0 rounded text-white/95 hover:bg-white/20" iconClassName="h-3 w-3" />
                      </div>
                    ))}
                  {dayEvents.length > 4 && <div className="text-xs text-gray-500 text-center font-medium">+{dayEvents.length - 4} nữa</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {viewMode === 'week' && (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border dark:border-gray-700 overflow-hidden flex flex-col">
          <div className="grid grid-cols-[60px_repeat(7,1fr)] border-b dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 sticky top-0 z-10">
            <div className="p-2 border-r dark:border-gray-700"></div>
            {weekDays.map((d, i) => (
              <div key={i} className={`border-r p-2 text-center last:border-r-0 dark:border-gray-700 sm:p-2.5 ${isSameDay(d, today) ? 'bg-indigo-50 font-bold text-indigo-600 dark:bg-indigo-900/20 dark:text-indigo-400' : 'font-medium text-gray-600 dark:text-gray-300'}`}>
                <div className="text-[11px] uppercase opacity-70 sm:text-xs">{format(d, 'EEE', { locale: vi })}</div>
                <div className="mt-0.5 text-base sm:text-lg">{format(d, 'dd')}</div>
                {getEventsForDate(d).filter(isGoogleAllDay).map(event => <div key={event.id} className="mt-1 flex min-w-0 items-center gap-0.5"><button type="button" aria-label={`${event.title} Cả ngày`} title={eventTitle(event)} onClick={() => openEditModal(event)} className="flex min-w-0 flex-1 items-center gap-1 truncate rounded bg-blue-100 px-1 py-0.5 text-left text-[10px] font-semibold text-blue-800 hover:bg-blue-200 dark:bg-blue-900/40 dark:text-blue-200"><CalendarDays className="h-3 w-3 shrink-0" /><span className="truncate">{event.title}</span></button><EventLocationLink location={event.location} className="shrink-0 rounded text-blue-700 hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-900/30" iconClassName="h-3 w-3" /></div>)}
              </div>
            ))}
          </div>
          <div className="custom-scrollbar relative max-h-[540px] overflow-y-auto sm:max-h-[600px]">
            <div className="grid grid-cols-[60px_repeat(7,1fr)] relative">
              <div className="relative border-r dark:border-gray-700 bg-white dark:bg-gray-800 z-10">
                {displayHours.map(h => (
                  <div key={h} className="text-xs text-gray-400 text-right pr-2 pt-1 border-b dark:border-gray-700" style={{ height: `${HOUR_HEIGHT}px` }}>{`${h.toString().padStart(2, '0')}:00`}</div>
                ))}
              </div>
              {weekDays.map((d, i) => {
                const dayEvents = getEventsForDate(d);
                return (
                  <div key={i} className={`relative border-r dark:border-gray-700 last:border-r-0 ${isSameDay(d, today) ? 'bg-indigo-50/30 dark:bg-indigo-900/10' : ''}`} style={{ height: `${displayHours.length * HOUR_HEIGHT}px` }} onClick={(e) => { const rect = e.currentTarget.getBoundingClientRect(); const y = e.clientY - rect.top; openAddModal(d, Math.floor(y / HOUR_HEIGHT) + displayStartHour); }}>
                    <div className="absolute inset-0">{displayHours.map(h => <button key={h} type="button" aria-label={`Thêm sự kiện ${format(d, 'dd/MM')} lúc ${h.toString().padStart(2, '0')}:00`} onClick={event => { event.stopPropagation(); openAddModal(d, h); }} className="block w-full border-b border-gray-200/60 text-left hover:bg-indigo-100/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400 dark:border-gray-700/50 dark:hover:bg-indigo-900/20" style={{ height: `${HOUR_HEIGHT}px` }} />)}</div>
                    {dayEvents.filter(e => !isGoogleAllDay(e)).map(e => {
                      const style = getEventStyle(e, d);
                      if (style.height === '0px') return null;
                      return (
                        <div key={e.id} onClick={(ev) => { ev.stopPropagation(); openEditModal(e); }} className="group absolute left-1 right-1 flex cursor-pointer flex-col overflow-hidden rounded-lg border border-white/20 p-1 text-white shadow-md transition-transform hover:z-20 hover:scale-[1.02] sm:p-1.5" style={{ ...style, backgroundColor: e.color }} title={eventTitle(e)}>
                          <div className="flex min-w-0 items-start gap-0.5"><div className="min-w-0 flex-1 text-xs font-semibold leading-tight line-clamp-2">
                            {isRecurring(e) && <Repeat className="mr-0.5 inline h-2.5 w-2.5 -mt-0.5 opacity-80" />}
                            {e.googleEventId && <CalendarDays className="mr-0.5 inline h-3 w-3 -mt-0.5 opacity-90" />}
                            {(e as any).isTask && <CheckCircle className="mr-0.5 inline h-3 w-3 -mt-0.5 opacity-80" />}
                            {e.title}
                          </div><EventLocationLink location={e.location} className="shrink-0 rounded text-white/95 hover:bg-white/20" iconClassName="h-3 w-3" /></div>
                          <div className="mt-0.5 text-[10px] font-medium opacity-90">{eventTimeRange(e, d)}</div>
                          {!(e as any).isTask && !e.googleEventId && !e.googleReadOnly && <button onClick={(ev) => { ev.stopPropagation(); deleteEvent(e.id); }} className="absolute bottom-1 right-1 rounded bg-black/20 p-0.5 opacity-0 transition-opacity hover:bg-black/40 group-hover:opacity-100"><X className="h-3 w-3" /></button>}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {viewMode === 'day' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-4 lg:gap-5">
          <div className="lg:col-span-3 bg-white dark:bg-gray-800 rounded-xl shadow-sm border dark:border-gray-700 overflow-hidden flex flex-col">
            <div className="border-b bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-900/50 sm:p-4">
               <h3 className="text-base font-bold text-indigo-600 dark:text-indigo-400 sm:text-lg">{format(currentDate, "EEEE, dd 'tháng' MM, yyyy", { locale: vi })}</h3>
               {getEventsForDate(currentDate).filter(isGoogleAllDay).map(event => <div key={event.id} className="mt-2 flex min-w-0 items-center gap-1"><button type="button" aria-label={`${event.title} Cả ngày`} title={eventTitle(event)} onClick={() => openEditModal(event)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-blue-100 px-2 py-1.5 text-left text-sm font-semibold text-blue-800 hover:bg-blue-200 dark:bg-blue-900/40 dark:text-blue-200 sm:px-3"><CalendarDays className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate">{event.title}</span><span className="ml-auto shrink-0 text-xs font-medium">Cả ngày</span></button><EventLocationLink location={event.location} className="shrink-0 rounded p-1 text-blue-700 hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-900/30" iconClassName="h-4 w-4" /></div>)}
            </div>
            <div className="custom-scrollbar relative max-h-[560px] overflow-y-auto sm:max-h-[620px]">
              <div className="grid grid-cols-[80px_1fr] relative">
                 <div className="relative border-r dark:border-gray-700 bg-white dark:bg-gray-800 z-10">
                   {displayHours.map(h => <div key={h} className="text-sm font-medium text-gray-500 text-right pr-4 pt-2 border-b dark:border-gray-700" style={{ height: `${HOUR_HEIGHT}px` }}>{`${h.toString().padStart(2, '0')}:00`}</div>)}
                 </div>
                 <div className="relative bg-gray-50/30 dark:bg-gray-900/20" style={{ height: `${displayHours.length * HOUR_HEIGHT}px` }} onClick={(e) => { const rect = e.currentTarget.getBoundingClientRect(); const y = e.clientY - rect.top; openAddModal(currentDate, Math.floor(y / HOUR_HEIGHT) + displayStartHour); }}>
                    {displayHours.map(h => <button key={h} type="button" aria-label={`Thêm sự kiện ${format(currentDate, 'dd/MM')} lúc ${h.toString().padStart(2, '0')}:00`} onClick={event => { event.stopPropagation(); openAddModal(currentDate, h); }} className="block w-full border-b border-gray-200/60 text-left hover:bg-indigo-100/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400 dark:border-gray-700/50 dark:hover:bg-indigo-900/20" style={{ height: `${HOUR_HEIGHT}px` }} />)}
                    {getEventsForDate(currentDate).filter(e => !isGoogleAllDay(e)).map(e => {
                       const style = getEventStyle(e, currentDate);
                       if (style.height === '0px') return null;
                       const compact = parseFloat(style.height) <= 28;
                       return (
                          <div key={e.id} onClick={(ev) => { ev.stopPropagation(); openEditModal(e); }} className={`group absolute left-2 right-4 flex cursor-pointer flex-col overflow-hidden rounded-xl border border-white/20 text-white shadow-lg transition-all hover:scale-[1.01] hover:shadow-xl ${compact ? 'px-2 py-0.5' : 'p-2 sm:p-3'}`} style={{ ...style, backgroundColor: e.color }} title={eventTitle(e)}>
                             <div className="flex min-w-0 items-start justify-between gap-1">
                                <span className={`min-w-0 flex-1 font-bold leading-tight ${compact ? 'truncate text-sm' : 'text-base'}`}>{isRecurring(e) && <Repeat className="mr-1 inline h-3.5 w-3.5 -mt-0.5 opacity-90" />}{e.googleEventId && <CalendarDays className="mr-1 inline h-3.5 w-3.5 -mt-0.5 opacity-90" />}{(e as any).isTask && <CheckCircle className="mr-1 inline h-3.5 w-3.5 -mt-0.5 opacity-90" />}{e.title}</span>
                                <EventLocationLink location={e.location} className="shrink-0 rounded text-white/95 hover:bg-white/20" iconClassName={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
                                {!(e as any).isTask && !e.googleEventId && !e.googleReadOnly && <button onClick={(ev) => { ev.stopPropagation(); deleteEvent(e.id); }} className="rounded-lg bg-black/20 p-1 opacity-0 transition-opacity hover:bg-black/40 group-hover:opacity-100"><X className="h-4 w-4"/></button>}
                             </div>
                             {!compact && <><div className="mt-1 flex items-center gap-1.5 text-sm font-medium opacity-90"><Clock className="h-3.5 w-3.5" />{eventTimeRange(e, currentDate)}</div>{e.description && <div className="mt-1 line-clamp-2 text-sm opacity-80">{e.description}</div>}</>}
                          </div>
                       )
                    })}
                 </div>
              </div>
            </div>
          </div>
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
              <h3 className="font-bold text-lg mb-4 dark:text-white flex items-center gap-2"><Sparkles className="w-5 h-5 text-indigo-500" /> Sự kiện & Việc hôm nay</h3>
              {getEventsForDate(currentDate).length === 0 ? (
                <div className="text-center py-8 text-gray-500"><div className="w-12 h-12 bg-gray-100 dark:bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-3"><Coffee className="w-6 h-6 text-gray-400" /></div>Ngày rảnh rỗi!</div>
              ) : (
                <div className="space-y-3">
                  {getEventsForDate(currentDate).map(e => (
                    <div key={e.id} onClick={() => openEditModal(e)} className="flex items-start gap-3 p-3 rounded-xl border border-transparent cursor-pointer hover:border-gray-200 dark:hover:border-gray-700 transition-colors" style={{ backgroundColor: `${e.color}15` }}>
                      <div className="w-4 h-4 rounded-full mt-0.5 flex-shrink-0 shadow-sm flex items-center justify-center text-white" style={{ backgroundColor: e.color }}>{e.googleEventId ? <CalendarDays className="w-2.5 h-2.5" /> : isRecurring(e) && <Repeat className="w-2.5 h-2.5" />}</div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold leading-tight dark:text-white">{e.title}</p>
                        <p className="mt-1 text-xs font-medium text-gray-600 dark:text-gray-400">{eventTimeRange(e, currentDate)}</p>
                        {e.googleCalendarName && <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">{e.googleCalendarName}</p>}
                        <EventLocationLink location={e.location} className="mt-1 max-w-full text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-300">{e.location}</EventLocationLink>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ĐÃ NÂNG CẤP: DETAIL PANEL HIỆN RA KHI CLICK VÀO TASK/SUBTASK TRÊN LỊCH */}
      {detailTaskData && (
        <div className="fixed inset-0 bg-black/40 z-50 flex justify-end" onClick={() => setDetailTask(null)}>
          <div className="bg-white dark:bg-gray-800 w-full max-w-lg shadow-2xl overflow-y-auto animate-slideInRight" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-white dark:bg-gray-800 border-b dark:border-gray-700 p-4 flex items-center justify-between z-10">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">Chi tiết công việc</h2>
              <button onClick={() => setDetailTask(null)} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><X className="w-5 h-5 text-gray-500" /></button>
            </div>
            <div className="p-5 space-y-5">
              <div>
                <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{detailTaskData.title}</h3>
                {detailTaskData.description && <p className="text-sm text-gray-600 dark:text-gray-400 whitespace-pre-wrap">{detailTaskData.description}</p>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-gray-50 dark:bg-gray-900/50 rounded-lg p-3">
                  <div className="text-xs text-gray-500 dark:text-gray-400 mb-1">Trạng thái</div>
                  <select value={detailTaskData.status || 'todo'} onChange={e => changeTaskStatus(detailTaskData.id, e.target.value as any)} className={`w-full px-2 py-1 rounded text-sm font-medium border-0 cursor-pointer ${statusConfig[detailTaskData.status || 'todo'].color}`}>
                    <option value="todo">📋 Chờ làm</option><option value="in_progress">🔄 Đang làm</option><option value="review">👁️ Đang review</option><option value="done">✅ Hoàn thành</option>
                  </select>
                </div>
                <div className="bg-gray-50 dark:bg-gray-900/50 rounded-lg p-3">
                  <div className="text-xs text-gray-500 dark:text-gray-400 mb-1">Hạn chót</div>
                  <div className="flex items-center gap-1"><Calendar className="w-4 h-4 text-gray-500" /><span className="text-sm font-medium text-gray-900 dark:text-white">{detailTaskData.dueDate ? format(parseLocalDate(detailTaskData.dueDate), 'dd/MM/yyyy') : '—'}</span></div>
                </div>
              </div>

              {detailTaskData.subtasks && detailTaskData.subtasks.length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                    <ListChecks className="w-4 h-4 text-indigo-600" /> Các bước thực hiện
                  </h4>
                  <div className="space-y-2">
                    {detailTaskData.subtasks.map(sub => (
                      <div key={sub.id} className={`p-3 rounded-lg border ${sub.completed ? 'bg-green-50 dark:bg-green-900/10 border-green-200' : 'bg-gray-50 dark:bg-gray-900/30 border-gray-200 dark:border-gray-700'}`}>
                        <div className="flex items-start gap-3">
                          <button onClick={() => toggleSubtask(detailTaskData.id, sub.id)} className="mt-0.5">
                            {sub.completed ? <CheckCircle2 className="w-5 h-5 text-green-500" /> : <Circle className="w-5 h-5 text-gray-400 hover:text-indigo-500" />}
                          </button>
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                               <span className={`text-sm font-medium ${sub.completed ? 'line-through text-gray-400' : 'text-gray-800 dark:text-gray-200'}`}>{sub.title}</span>
                               {sub.priority && <span className={`px-1.5 py-0.5 text-[10px] rounded-full ${priorityConfig[sub.priority as keyof typeof priorityConfig]?.color}`}>{priorityConfig[sub.priority as keyof typeof priorityConfig]?.label}</span>}
                            </div>
                            {(sub.startTime || sub.endTime) && (
                               <div className="text-xs text-gray-500 mt-1.5 font-medium flex items-center gap-1 bg-white dark:bg-gray-800 px-2 py-1 rounded w-fit border dark:border-gray-600 shadow-sm">
                                  <Clock className="w-3 h-3" />
                                  {sub.dueDate ? format(parseLocalDate(sub.dueDate), 'dd/MM/yyyy') : ''}
                                  {(sub.startTime || sub.endTime) ? ` • ${sub.startTime || '00:00'} - ${sub.endTime || '23:59'}` : ''}
                               </div>
                            )}
                          </div>
                          <button onClick={() => deleteSubtaskCtx(detailTaskData.id, sub.id)} className="p-1 hover:bg-red-100 rounded text-gray-400 hover:text-red-500"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {googleEvent && !showModal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setGoogleEvent(null)}>
        <section role="dialog" aria-label="Sự kiện Google Calendar" className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-gray-800" onClick={event => event.stopPropagation()}>
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold text-indigo-600 dark:text-indigo-300">Google Calendar · {googleWritable ? 'Có thể sửa' : 'Sự kiện đã đồng bộ'}</p><h2 className="mt-1 break-words text-xl font-bold text-gray-900 dark:text-white">{googleEvent.title}</h2></div><button type="button" onClick={() => setGoogleEvent(null)} aria-label="Đóng sự kiện Google" className="rounded-lg p-1 hover:bg-gray-100 dark:hover:bg-gray-700"><X className="h-5 w-5 text-gray-500" /></button></div>
          <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{format(parseLocalDate(eventDate(googleEvent.startDate)), 'dd/MM/yyyy')}{googleEvent.endDate && eventDate(googleEvent.endDate) !== eventDate(googleEvent.startDate) ? ` – ${format(parseLocalDate(eventDate(googleEvent.endDate)), 'dd/MM/yyyy')}` : ''} · {eventTimeRange(googleEvent, eventDate(googleEvent.startDate))}</p>
          {googleEvent.googleCalendarName && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Lịch: {googleEvent.googleCalendarName}</p>}
          {isRecurring(googleEvent) && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Sự kiện lặp trên Google</p>}
          {googleEvent.location && <div className="mt-2 flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200">{!googleMapsUrl(googleEvent.location) && <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />}<div className="min-w-0"><p className="font-medium">Địa điểm</p>{googleMapsUrl(googleEvent.location) ? <EventLocationLink location={googleEvent.location} label="Mở Google Maps" className="max-w-full text-indigo-600 hover:underline dark:text-indigo-300">{googleEvent.location}</EventLocationLink> : <p className="break-words">{googleEvent.location}</p>}</div></div>}
          {googleEvent.description && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-gray-700 dark:text-gray-200">{googleEvent.description}</p>}
          {!!googleEvent.attendees?.length && <p className="mt-2 text-sm text-gray-700 dark:text-gray-200">Khách: {googleEvent.attendees.map(item => item.email).join(', ')}</p>}
          {googleEvent.attendees?.some(item => item.self || item.email.toLowerCase() === googleStatus?.googleEmail?.toLowerCase()) && <div className="mt-2 flex flex-wrap gap-2"><span className="text-xs text-gray-600 dark:text-gray-300">Phản hồi lời mời:</span>{([{ value: 'accepted', label: 'Tham gia' }, { value: 'tentative', label: 'Có thể' }, { value: 'declined', label: 'Từ chối' }] as const).map(item => <button key={item.value} type="button" onClick={() => void respondGoogle(item.value)} disabled={googleSaving} className="rounded border border-indigo-300 px-2 py-1 text-xs text-indigo-700 dark:text-indigo-300">{item.label}</button>)}</div>}
          {googleEvent.googleConferenceLink && <a className="mt-2 inline-block text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-300" href={googleEvent.googleConferenceLink} target="_blank" rel="noopener noreferrer">Tham gia Google Meet</a>}
          <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">Thay đổi được đồng bộ hai chiều với Google. Bạn có thể sửa, xóa hoặc chọn lịch đích nếu có quyền.</p>
          {googleStatus?.connected && googleStatus.canEdit !== true && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Kết nối hiện tại chỉ có quyền đọc. Hãy cấp quyền sửa để chỉnh sửa từ Life OS.</p>}
          {validationError && <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-300">{validationError}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {googleWritable ? <><button type="button" onClick={openGoogleEdit} className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Sửa sự kiện</button><button type="button" onClick={() => setConfirmGoogleDelete(true)} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300">Xóa sự kiện</button></> : <button type="button" onClick={requestGooglePermission} disabled={!googleStatus} className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{!googleStatus ? 'Đang kiểm tra quyền…' : googleStatus.connected ? 'Cấp quyền sửa' : 'Kết nối để sửa'}</button>}
            {googleEvent.googleHtmlLink && <a href={googleEvent.googleHtmlLink} target="_blank" rel="noopener noreferrer" className="inline-flex text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Mở trong Google Calendar</a>}
          </div>
          {confirmGoogleDelete && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-700 dark:bg-red-950/30 dark:text-red-200"><p>Xóa sẽ áp dụng trực tiếp trên Google Calendar.</p>{(googleEvent.googleRecurringEventId || googleEvent.googleRecurrence?.length) && <select aria-label="Phạm vi xóa" value={deleteScope} onChange={event => setDeleteScope(event.target.value as typeof deleteScope)} className="mt-2 w-full rounded border p-2"><option value="this">Chỉ lần này</option><option value="future">Lần này và các lần sau</option><option value="all">Toàn bộ chuỗi</option></select>}<div className="mt-2 flex gap-2"><button type="button" onClick={() => setConfirmGoogleDelete(false)} className="rounded border px-3 py-1">Hủy</button><button type="button" onClick={() => void deleteGoogle()} disabled={googleSaving} className="rounded bg-red-600 px-3 py-1 text-white disabled:opacity-50">{googleSaving ? 'Đang xóa…' : 'Xác nhận xóa'}</button></div></div>}
        </section>
      </div>}

      {/* Modal Thêm/Sửa Sự kiện Lịch */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div role="dialog" aria-label={editingGoogle ? 'Sửa sự kiện Google Calendar' : editingEventId ? 'Sửa sự kiện' : 'Thêm sự kiện'} className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md p-6 shadow-2xl animate-fadeIn max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2"><Plus className="w-6 h-6 text-indigo-600" /> {editingEventId ? 'Sửa sự kiện' : 'Thêm sự kiện'}</h2>
              <button type="button" onClick={closeModal} aria-label="Đóng biểu mẫu sự kiện" disabled={googleSaving} className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors disabled:opacity-50"><X className="w-5 h-5 text-gray-500" /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-5">
              <DataFeedback mutationError={eventMutationError || validationError} />
              {editingGoogle && <p className="rounded-lg bg-indigo-50 p-3 text-xs leading-5 text-indigo-800 dark:bg-indigo-950/30 dark:text-indigo-200">Thay đổi được lưu trực tiếp trên Google. Chọn phạm vi nếu muốn áp dụng cho chuỗi sự kiện lặp.</p>}
              {editingGoogle && googleStatus?.canEdit === false && <button type="button" onClick={requestGooglePermission} className="w-fit rounded-lg border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-200">Cấp quyền sửa</button>}
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tiêu đề sự kiện *</label><input type="text" aria-label="Tiêu đề sự kiện" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="w-full p-3 border dark:border-gray-600 rounded-xl dark:bg-gray-700 dark:text-white focus:ring-2 focus:ring-indigo-500 bg-gray-50 dark:bg-gray-800" required maxLength={editingGoogle ? 1024 : undefined} placeholder="VD: Họp dự án..." /></div>
              {(!editingGoogle && googleStatus?.connected && googleStatus.canEdit && calendarOptions.length > 0) && <div><label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Lưu vào</label><select aria-label="Lưu vào" value={form.calendarId} onChange={e => setForm({ ...form, calendarId: e.target.value })} className="w-full rounded-lg border p-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"><option value="">Life OS (không đồng bộ)</option>{calendarOptions.map(calendar => <option key={calendar.id} value={calendar.id}>{calendar.summary}</option>)}</select></div>}
              {editingGoogle && googleEvent?.googleCalendarName && <p className="text-xs text-gray-500 dark:text-gray-400">Lịch hiện tại: {googleEvent.googleCalendarName}</p>}
              {editingGoogle && (googleEvent?.googleRecurringEventId || googleEvent?.googleRecurrence?.length) && <div><label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Phạm vi sửa</label><select aria-label="Phạm vi sửa" value={form.scope} onChange={e => setForm({ ...form, scope: e.target.value as typeof form.scope })} className="w-full rounded-lg border p-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"><option value="this">Chỉ lần này</option><option value="future">Lần này và các lần sau</option><option value="all">Toàn bộ chuỗi</option></select></div>}
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300"><input type="checkbox" checked={form.allDay} onChange={e => setForm({ ...form, allDay: e.target.checked })} className="h-4 w-4 accent-indigo-600" /> Cả ngày</label>
              <div className="grid grid-cols-2 gap-4 bg-gray-50 dark:bg-gray-900/50 p-4 rounded-xl border dark:border-gray-700">
                <div className="space-y-2"><label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Bắt đầu</label><input type="date" aria-label="Ngày bắt đầu" value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value, endDate: !form.endDate || form.endDate === form.startDate ? e.target.value : form.endDate })} className="w-full p-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500" required />{!form.allDay && <input type="time" aria-label="Giờ bắt đầu" step={form.startTime.length > 5 || form.endTime.length > 5 ? 1 : 60} value={form.startTime} onChange={e => changeStartTime(e.target.value)} className="w-full p-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500" required />}</div>
                <div className="space-y-2"><label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Kết thúc</label><input type="date" aria-label="Ngày kết thúc" value={form.endDate} onChange={e => setForm({ ...form, endDate: e.target.value })} className="w-full p-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500" required />{!form.allDay && <input type="time" aria-label="Giờ kết thúc" step={form.startTime.length > 5 || form.endTime.length > 5 ? 1 : 60} value={form.endTime} onChange={e => setForm({ ...form, endTime: e.target.value })} className="w-full p-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500" required />}</div>
              </div>
              <div><label htmlFor="calendar-event-location" className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Địa điểm</label><div className="relative"><MapPin aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-500" /><input id="calendar-event-location" aria-label="Địa điểm" value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} maxLength={1024} className="w-full rounded-lg border py-2 pl-9 pr-3 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white" placeholder="Địa chỉ, tên địa điểm hoặc liên kết Google Maps" /></div><EventLocationLink location={form.location} label="Mở Google Maps" className="mt-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Mở Google Maps</EventLocationLink></div>
              <details open={editingEventId ? true : undefined} className="rounded-xl border border-gray-200 p-3 dark:border-gray-700"><summary className="cursor-pointer text-sm font-medium text-indigo-600 dark:text-indigo-400">{editingGoogle ? 'Ghi chú sự kiện' : 'Tùy chọn nâng cao (lặp lại, ghi chú, màu)'}</summary><div className="mt-3 space-y-4">{(!editingGoogle || form.scope === 'all') && <div className="space-y-2">
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1"><Repeat className="w-3 h-3"/> Lặp lại sự kiện</label>
                  <select value={form.recurring} onChange={e => { const val = e.target.value; let days = form.recurringDays; if (val === 'weekly_custom' && days.length === 0) { const dStr = form.startDate; const d = dStr ? parseLocalDate(dStr) : todayDate(); days = [d.getDay()]; } setForm({ ...form, recurring: val as any, recurringDays: days }); }} className="w-full p-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500"><option value="">Không lặp lại</option><option value="daily">Hằng ngày</option><option value="weekly">Hằng tuần (Cùng thứ)</option><option value="weekly_custom">Tùy chọn thứ trong tuần</option><option value="biweekly">Hai tuần một lần</option><option value="weekdays">Các ngày trong tuần</option><option value="monthly">Hằng tháng (Cùng ngày)</option><option value="yearly">Hằng năm</option></select>
                  {form.recurring === 'weekly_custom' && <div className="flex gap-1 mt-2">{[{ l: 'T2', v: 1 }, { l: 'T3', v: 2 }, { l: 'T4', v: 3 }, { l: 'T5', v: 4 }, { l: 'T6', v: 5 }, { l: 'T7', v: 6 }, { l: 'CN', v: 0 }].map(day => { const isSelected = form.recurringDays.includes(day.v); return <button key={day.v} type="button" onClick={() => { const next = isSelected ? form.recurringDays.filter(d => d !== day.v) : [...form.recurringDays, day.v]; setForm({...form, recurringDays: next}); }} className={`flex-1 py-1.5 text-xs font-bold rounded-md transition-colors border ${isSelected ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>{day.l}</button> })}</div>}
                  {form.recurring && <div className="mt-3 pt-2 border-t border-dashed dark:border-gray-700"><label className="block text-xs font-bold text-gray-500 mb-1">Lặp lại đến ngày (Tùy chọn)</label><input type="date" value={form.recurringEndDate} onChange={e => setForm({...form, recurringEndDate: e.target.value})} min={form.startDate} className="w-full p-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500" /></div>}
                </div>}
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Ghi chú thêm</label><textarea aria-label="Ghi chú thêm" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="w-full p-3 border dark:border-gray-600 rounded-xl dark:bg-gray-700 dark:text-white resize-none bg-gray-50 dark:bg-gray-800 focus:ring-2 focus:ring-indigo-500" rows={2} maxLength={editingGoogle ? 8192 : undefined} placeholder="Nhập ghi chú..." /></div>
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{editingGoogle ? 'Màu sự kiện' : 'Phân loại màu sắc'}</label><div className="flex gap-3 flex-wrap">{(editingGoogle || form.calendarId ? Object.values(GOOGLE_EVENT_COLORS) : eventColors).map(color => <button key={color} type="button" aria-label={`Màu ${color}`} onClick={() => setForm({ ...form, color })} className={`w-8 h-8 rounded-full transition-all duration-200 ${form.color === color ? 'ring-4 ring-offset-2 ring-indigo-200 dark:ring-offset-gray-800 scale-110 shadow-lg' : 'hover:scale-110 opacity-80 hover:opacity-100'}`} style={{ backgroundColor: color }} />)}</div></div>
              {(editingGoogle || form.calendarId) && <><div><label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Khách mời (email, phân cách bằng dấu phẩy)</label><input aria-label="Khách mời" value={form.attendees} onChange={e => setForm({ ...form, attendees: e.target.value })} className="w-full rounded-lg border p-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white" placeholder="email@example.com" /></div><div className="grid grid-cols-2 gap-2"><div><label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Nhắc nhở</label><select aria-label="Nhắc nhở" value={form.reminder} onChange={e => setForm({ ...form, reminder: e.target.value })} className="w-full rounded-lg border p-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"><option value="">Không đặt</option><option value="default">Mặc định lịch</option><option value="0">Khi bắt đầu</option><option value="10">10 phút trước</option><option value="30">30 phút trước</option><option value="60">1 giờ trước</option><option value="1440">1 ngày trước</option></select></div><div><label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Hiển thị</label><select aria-label="Trạng thái bận" value={form.transparency} onChange={e => setForm({ ...form, transparency: e.target.value })} className="w-full rounded-lg border p-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"><option value="">Mặc định</option><option value="opaque">Bận</option><option value="transparent">Rảnh</option></select></div></div><div><label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Quyền riêng tư</label><select aria-label="Quyền riêng tư" value={form.visibility} onChange={e => setForm({ ...form, visibility: e.target.value })} className="w-full rounded-lg border p-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"><option value="">Mặc định lịch</option><option value="default">Mặc định</option><option value="public">Công khai</option><option value="private">Riêng tư</option><option value="confidential">Bảo mật</option></select></div><div><label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Tệp đính kèm (mỗi URL một dòng)</label><textarea aria-label="Tệp đính kèm" value={form.attachments} onChange={e => setForm({ ...form, attachments: e.target.value })} className="w-full rounded-lg border p-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white" rows={2} /></div><div className="flex flex-wrap gap-3 text-xs text-gray-700 dark:text-gray-200"><label className="flex items-center gap-1"><input type="checkbox" checked={form.notifyGuests} onChange={e => setForm({ ...form, notifyGuests: e.target.checked })} /> Gửi email cho khách</label><label className="flex items-center gap-1"><input type="checkbox" checked={form.addConference} onChange={e => setForm({ ...form, addConference: e.target.checked })} /> Tạo Google Meet</label><label className="flex items-center gap-1"><input type="checkbox" checked={form.guestsCanModify} onChange={e => setForm({ ...form, guestsCanModify: e.target.checked })} /> Khách có thể sửa</label><label className="flex items-center gap-1"><input type="checkbox" checked={form.guestsCanInviteOthers} onChange={e => setForm({ ...form, guestsCanInviteOthers: e.target.checked })} /> Khách có thể mời</label><label className="flex items-center gap-1"><input type="checkbox" checked={form.guestsCanSeeOtherGuests} onChange={e => setForm({ ...form, guestsCanSeeOtherGuests: e.target.checked })} /> Xem khách khác</label></div>{editingGoogle && calendarOptions.length > 1 && <div><label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Chuyển sang lịch khác (sự kiện đơn)</label><select aria-label="Chuyển sang lịch khác" value={form.destinationCalendarId} onChange={e => setForm({ ...form, destinationCalendarId: e.target.value })} className="w-full rounded-lg border p-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"><option value="">Không chuyển</option>{calendarOptions.filter(calendar => calendar.id !== googleEvent?.googleCalendarId).map(calendar => <option key={calendar.id} value={calendar.id}>{calendar.summary}</option>)}</select></div>}</>}
              </div></details>
              <div className="pt-3 flex gap-3"><button type="button" onClick={closeModal} disabled={googleSaving} className="flex-1 py-3 border dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-xl font-bold hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-50">Hủy</button><button type="submit" disabled={isSaving || googleSaving} className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-3 rounded-xl font-bold transition-colors shadow-md shadow-indigo-500/25 disabled:opacity-50">{googleSaving ? 'Đang lưu lên Google…' : editingEventId ? 'Cập nhật' : 'Lưu sự kiện'}</button></div>
            </form>
          </div>
        </div>
      )}
      <style>{`.custom-scrollbar::-webkit-scrollbar { width: 6px; } .custom-scrollbar::-webkit-scrollbar-track { background: transparent; } .custom-scrollbar::-webkit-scrollbar-thumb { background-color: rgba(156, 163, 175, 0.5); border-radius: 10px; }`}</style>
      </>}
    </div>
  );
}
