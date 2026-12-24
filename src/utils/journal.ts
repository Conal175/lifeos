import { endOfMonth, endOfWeek, endOfYear, format, isWithinInterval, startOfMonth, startOfWeek, startOfYear, subDays } from 'date-fns';
import { vi } from 'date-fns/locale';
import type { Journal } from '../types';
import { calendarDate, getLocalDateString, parseLocalDate, todayDate } from './date';

export const JOURNAL_MOODS = [
  { value: 1, label: 'Rất buồn', emoji: '😢', color: '#ef4444' },
  { value: 2, label: 'Buồn', emoji: '😟', color: '#f97316' },
  { value: 3, label: 'Bình thường', emoji: '😐', color: '#eab308' },
  { value: 4, label: 'Vui', emoji: '😊', color: '#22c55e' },
  { value: 5, label: 'Rất vui', emoji: '😄', color: '#06b6d4' },
] as const;

export const JOURNAL_PROMPTS = [
  { label: 'Điều đáng nhớ', text: 'Điều đáng nhớ hôm nay:\n' },
  { label: 'Điều biết ơn', text: 'Hôm nay tôi biết ơn vì:\n' },
  { label: 'Ngày mai', text: 'Điều tôi muốn làm khác vào ngày mai:\n' },
];

export interface JournalForm { date: string; content: string; mood: number | null; weight?: number; sleepHours?: number; locked: boolean }
export interface JournalDraft { form: JournalForm; savedAt: string }
export type JournalDrafts = Record<string, JournalDraft>;
export type JournalDateFilter = 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';
export type JournalMoodFilter = 'all' | 'none' | number;
export type JournalPrivacyFilter = 'all' | 'locked' | 'open';
export interface JournalFilters { search: string; date: JournalDateFilter; mood: JournalMoodFilter; privacy: JournalPrivacyFilter; sort: 'desc' | 'asc'; from: string; to: string }

export const emptyJournalForm = (): JournalForm => ({ date: getLocalDateString(), content: '', mood: null, locked: true });
export const journalLocked = (entry: Pick<Journal, 'locked'>): boolean => entry.locked !== false;
export const journalMood = (value: unknown): number | null => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
export const journalNumber = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
export const journalDay = (value: string): string => calendarDate(value);
export const journalDraftKey = (entryId?: string | null): string => entryId || 'new';

export function validJournalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1) return false;
  const date = new Date(0); date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function journalFormFrom(entry: Journal): JournalForm {
  return { date: journalDay(entry.date), content: entry.content || '', mood: journalMood(entry.mood), weight: journalNumber(entry.weight), sleepHours: journalNumber(entry.sleepHours), locked: journalLocked(entry) };
}

export function journalFormDirty(form: JournalForm, baseline: JournalForm): boolean {
  return form.date !== baseline.date || form.content !== baseline.content || form.mood !== baseline.mood || form.weight !== baseline.weight || form.sleepHours !== baseline.sleepHours || form.locked !== baseline.locked;
}

export function journalValidation(form: JournalForm): string | null {
  if (!validJournalDate(form.date)) return 'Chọn ngày nhật ký hợp lệ.';
  if (!form.content.trim()) return 'Nhập nội dung nhật ký trước khi lưu.';
  if (form.mood !== null && journalMood(form.mood) === null) return 'Tâm trạng phải từ 1 đến 5 hoặc để trống.';
  if (form.sleepHours !== undefined && (!Number.isFinite(form.sleepHours) || form.sleepHours < 0 || form.sleepHours > 24 || Math.abs(form.sleepHours * 100 - Math.round(form.sleepHours * 100)) > 0.000001)) return 'Giấc ngủ phải từ 0 đến 24 giờ, tối đa 2 chữ số thập phân.';
  if (form.weight !== undefined && (!Number.isFinite(form.weight) || form.weight <= 0 || form.weight > 999.99 || Math.abs(form.weight * 100 - Math.round(form.weight * 100)) > 0.000001)) return 'Cân nặng phải lớn hơn 0, không quá 999,99 kg và tối đa 2 chữ số thập phân.';
  return null;
}

const fold = (value: string): string => value.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
export const journalSearch = (value: string): string => fold(value);

export function journalEntryOrder(left: Journal, right: Journal): number {
  const date = journalDay(right.date).localeCompare(journalDay(left.date));
  if (date) return date;
  const created = (right.createdAt || '').localeCompare(left.createdAt || '');
  return created || left.id.localeCompare(right.id);
}

export function filterJournal(entries: Journal[], filters: JournalFilters): Journal[] {
  const today = todayDate();
  const todayKey = calendarDate(today);
  const range = filters.date === 'today' ? [todayKey, todayKey] : filters.date === 'week' ? [format(startOfWeek(today, { weekStartsOn: 1 }), 'yyyy-MM-dd'), format(endOfWeek(today, { weekStartsOn: 1 }), 'yyyy-MM-dd')] : filters.date === 'month' ? [format(startOfMonth(today), 'yyyy-MM-dd'), format(endOfMonth(today), 'yyyy-MM-dd')] : filters.date === 'year' ? [format(startOfYear(today), 'yyyy-MM-dd'), format(endOfYear(today), 'yyyy-MM-dd')] : filters.date === 'custom' ? [filters.from, filters.to] : ['', ''];
  const query = journalSearch(filters.search);
  const result = entries.filter(entry => {
    const date = journalDay(entry.date);
    if (range[0] && date < range[0] || range[1] && date > range[1]) return false;
    if (filters.mood === 'none' && journalMood(entry.mood) !== null || typeof filters.mood === 'number' && journalMood(entry.mood) !== filters.mood) return false;
    if (filters.privacy === 'locked' && !journalLocked(entry) || filters.privacy === 'open' && journalLocked(entry)) return false;
    const searchable = journalSearch(`${entry.content || ''} ${date} ${date.split('-').reverse().join('/')} ${validJournalDate(date) ? format(parseLocalDate(date), 'EEEE', { locale: vi }) : ''} ${journalMood(entry.mood) ? JOURNAL_MOODS[journalMood(entry.mood)! - 1].label : 'Chưa chọn'}`);
    if (query && !query.split(' ').every(term => searchable.includes(term))) return false;
    return true;
  }).sort(journalEntryOrder);
  return filters.sort === 'asc' ? result.sort((left, right) => journalDay(left.date).localeCompare(journalDay(right.date)) || (left.createdAt || '').localeCompare(right.createdAt || '') || left.id.localeCompare(right.id)) : result;
}

const average = (values: number[]): number | null => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const dailyAverage = (entries: Journal[], metric: (entry: Journal) => number | null | undefined): number | null => {
  const days = new Map<string, number[]>();
  for (const entry of entries) { const value = metric(entry); if (value === null || value === undefined) continue; const day = journalDay(entry.date); const values = days.get(day) || []; values.push(value); days.set(day, values); }
  return average([...days.values()].map(values => average(values)!).filter((value): value is number => value !== null));
};
const entryMood = (entry: Journal): number | null => journalMood(entry.mood);
const entrySleep = (entry: Journal): number | undefined => journalNumber(entry.sleepHours);

export function journalChart(entries: Journal[], now = todayDate()) {
  return Array.from({ length: 30 }, (_, index) => {
    const day = subDays(now, 29 - index); const key = calendarDate(day);
    const daily = entries.filter(entry => journalDay(entry.date) === key);
    return { date: format(day, 'dd'), fullDate: format(day, 'dd/MM'), mood: average(daily.map(entryMood).filter((value): value is number => value !== null)), sleep: average(daily.map(entrySleep).filter((value): value is number => value !== undefined)) };
  });
}

export function journalStats(entries: Journal[], now = todayDate()) {
  const month = entries.filter(entry => { const date = parseLocalDate(entry.date); return isWithinInterval(date, { start: startOfMonth(now), end: endOfMonth(now) }); });
  const dates = new Set(entries.map(entry => journalDay(entry.date)));
  let streak = 0; let day = now;
  if (!dates.has(calendarDate(day))) day = subDays(day, 1);
  while (dates.has(calendarDate(day))) { streak++; day = subDays(day, 1); }
  const latestWeight = [...entries].sort(journalEntryOrder).find(entry => journalNumber(entry.weight) !== undefined)?.weight;
  return { total: entries.length, thisMonth: month.length, avgMood: dailyAverage(month, entryMood), avgSleep: dailyAverage(month, entrySleep), latestWeight: journalNumber(latestWeight), streak };
}

const draftStorageKey = (userId: string): string => `lifeos:journal-drafts:v1:${userId}`;
const draftForm = (value: unknown): JournalForm | null => {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  if (typeof data.date !== 'string' || !validJournalDate(data.date) || typeof data.content !== 'string') return null;
  return { date: data.date, content: data.content, mood: journalMood(data.mood), weight: journalNumber(data.weight), sleepHours: journalNumber(data.sleepHours), locked: data.locked !== false };
};

export function readJournalDrafts(userId?: string): JournalDrafts {
  if (!userId || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(draftStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1 || !parsed.drafts || typeof parsed.drafts !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed.drafts).flatMap(([key, value]) => {
      if (!value || typeof value !== 'object') return [];
      const data = value as Record<string, unknown>; const form = draftForm(data.form);
      return form && typeof data.savedAt === 'string' ? [[key, { form, savedAt: data.savedAt }]] : [];
    }));
  } catch { return {}; }
}

export function writeJournalDrafts(userId: string | undefined, drafts: JournalDrafts): boolean {
  if (!userId || typeof window === 'undefined') return false;
  try { window.localStorage.setItem(draftStorageKey(userId), JSON.stringify({ version: 1, drafts })); return true; } catch { return false; }
}

export function clearJournalDrafts(userId?: string): void {
  if (!userId || typeof window === 'undefined') return;
  try { window.localStorage.removeItem(draftStorageKey(userId)); } catch { /* Storage may be unavailable. */ }
}
