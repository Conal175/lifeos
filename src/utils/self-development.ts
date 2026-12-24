import { subDays } from 'date-fns';
import type { Activity, ActivityLog, Goal, Habit, Milestone } from '../types';
import { calendarDate, getLocalDateString, parseLocalDate } from './date';
import { aiMilestoneId } from './ai-planning';

export type DevelopmentTab = 'daily' | 'goals';
export type DailyFilter = 'all' | 'pending' | 'done' | 'check' | 'metric';
export interface DailyGroup { key: string; name: string; icon: string; color: string; habits: Habit[]; activities: Activity[] }
export interface MetricGroup { key: string; unit: string; target: number; activities: Activity[] }
export interface DailyPreset { name: string; icon: string; color: string; mode: 'check' | 'metric'; unit?: string; target?: number }

export const DEVELOPMENT_PRESETS: DailyPreset[] = [
  { name: 'Đọc sách', icon: '📚', color: '#3b82f6', mode: 'metric', unit: 'trang', target: 30 },
  { name: 'Thiền', icon: '🧘', color: '#8b5cf6', mode: 'metric', unit: 'phút', target: 15 },
  { name: 'Chạy bộ', icon: '🏃', color: '#ef4444', mode: 'metric', unit: 'km', target: 5 },
  { name: 'Tập thể dục', icon: '🏋️', color: '#22c55e', mode: 'metric', unit: 'phút', target: 60 },
  { name: 'Dậy sớm', icon: '🌅', color: '#f97316', mode: 'check' },
  { name: 'Học ngoại ngữ', icon: '🌍', color: '#3b82f6', mode: 'metric', unit: 'phút', target: 30 },
  { name: 'Viết lách', icon: '✍️', color: '#ec4899', mode: 'metric', unit: 'từ', target: 500 },
  { name: 'Uống nước', icon: '💧', color: '#06b6d4', mode: 'metric', unit: 'ly', target: 8 },
];
export const DEVELOPMENT_ICONS = ['🎯', '📚', '🧘', '🏃', '💪', '🌍', '✍️', '🚶', '💧', '🍳', '🎨', '🧠', '🏋️'];
export const DEVELOPMENT_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#22c55e', '#06b6d4', '#3b82f6'];
export const DEVELOPMENT_GOAL_CATEGORIES = ['Cá nhân', 'Sự nghiệp', 'Học tập', 'Sức khỏe', 'Mối quan hệ', 'Kỹ năng'];

export const developmentNameKey = (value: string): string => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
export const developmentMatches = (name: string, query: string): boolean => { const key = developmentNameKey(name); const terms = developmentNameKey(query).split(' ').filter(Boolean); return terms.length ? terms.every(part => key.includes(part)) : !query.trim() || name.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')); };
export const developmentTab = (value: string | null): DevelopmentTab => value === 'goals' ? 'goals' : 'daily';
export const legacyDailyFilter = (value: string | null): DailyFilter => value === 'habits' ? 'check' : value === 'activities' ? 'metric' : 'all';

export function validDevelopmentDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number); if (year < 1) return false;
  const date = new Date(0); date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
const dateKey = (value: string): string => typeof value === 'string' ? calendarDate(value) : '';
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const unitKey = (value: string): string => developmentNameKey(value || 'lần') || value.trim().toLocaleLowerCase('vi') || 'lan';

export function groupDailyItems(habits: Habit[], activities: Activity[]): DailyGroup[] {
  const groups = new Map<string, DailyGroup>();
  for (const habit of habits) {
    const key = developmentNameKey(habit.name || '') || `legacy-habit:${habit.id}`;
    const group = groups.get(key) || { key, name: habit.name?.trim() || 'Mục chưa đặt tên', icon: habit.icon || '🎯', color: habit.color || '#6366f1', habits: [], activities: [] };
    group.habits.push(habit); groups.set(key, group);
  }
  for (const activity of activities) {
    const key = developmentNameKey(activity.name || '') || `legacy-activity:${activity.id}`;
    const group = groups.get(key) || { key, name: activity.name?.trim() || 'Mục chưa đặt tên', icon: activity.icon || '🎯', color: activity.color || '#6366f1', habits: [], activities: [] };
    group.activities.push(activity); groups.set(key, group);
  }
  return [...groups.values()].sort((left, right) => left.name.localeCompare(right.name, 'vi'));
}

export function metricGroups(group: DailyGroup): MetricGroup[] {
  const groups = new Map<string, MetricGroup>();
  for (const activity of group.activities) {
    const key = unitKey(activity.unit || ''); const unit = activity.unit?.trim() || 'lần';
    const metric = groups.get(key) || { key, unit, target: 0, activities: [] };
    metric.activities.push(activity); if (positive(activity.targetPerDay)) metric.target = Math.max(metric.target, activity.targetPerDay); groups.set(key, metric);
  }
  return [...groups.values()];
}

export function habitDone(group: DailyGroup, date: string): boolean {
  return group.habits.some(habit => (habit.completedDates || []).some(value => dateKey(value) === date));
}

export function metricValue(metric: MetricGroup, date: string): number | undefined {
  const values = metric.activities.flatMap(activity => (activity.logs || []).filter(log => dateKey(log.date) === date && positive(log.value)).map(log => log.value));
  return values.length ? Math.max(...values) : undefined;
}

export function metricNote(metric: MetricGroup, date: string): string | undefined {
  for (const activity of metric.activities) { const log = (activity.logs || []).find(item => dateKey(item.date) === date && positive(item.value) && item.note?.trim()); if (log?.note?.trim()) return log.note; }
  return undefined;
}

export function dailyDone(group: DailyGroup, date: string): boolean {
  return habitDone(group, date) || metricGroups(group).some(metric => metricValue(metric, date) !== undefined);
}

export function dailyDates(group: DailyGroup): string[] {
  const dates = new Set<string>();
  for (const habit of group.habits) for (const value of habit.completedDates || []) { const date = dateKey(value); if (validDevelopmentDate(date)) dates.add(date); }
  for (const activity of group.activities) for (const log of activity.logs || []) { const date = dateKey(log.date); if (positive(log.value) && validDevelopmentDate(date)) dates.add(date); }
  return [...dates].sort();
}

export function dailyStreak(group: DailyGroup, today = getLocalDateString()): number {
  const dates = new Set(dailyDates(group)); let day = today; let count = 0;
  if (!dates.has(day)) day = calendarDate(subDays(parseLocalDate(day), 1));
  while (dates.has(day)) { count++; day = calendarDate(subDays(parseLocalDate(day), 1)); }
  return count;
}

export function weekDates(today = getLocalDateString()): string[] {
  return Array.from({ length: 7 }, (_, index) => calendarDate(subDays(parseLocalDate(today), 6 - index)));
}

export function dailyFilterMatches(group: DailyGroup, filter: DailyFilter, date: string): boolean {
  if (filter === 'check') return group.habits.length > 0;
  if (filter === 'metric') return group.activities.length > 0;
  if (filter === 'pending') return !dailyDone(group, date);
  if (filter === 'done') return dailyDone(group, date);
  return true;
}

export function relatedGoals(group: DailyGroup, goals: Goal[]): Goal[] {
  return goals.filter(goal => developmentNameKey(goal.title || '') === group.key || (goal.milestones || []).some(milestone => developmentNameKey(milestone.title || '') === group.key));
}

export function uniqueDevelopmentTitles(values: string[], existing: string[] = []): string[] {
  const seen = new Set(existing.map(developmentNameKey).filter(Boolean));
  return values.flatMap(value => { const title = value.trim(); const key = developmentNameKey(title); if (!key || seen.has(key)) return []; seen.add(key); return [title]; });
}

export function goalProgress(goal: Goal): { done: number; total: number; percent: number } {
  const milestones = goal.milestones || []; const done = milestones.filter(item => item.completed).length; const total = milestones.length;
  return { done, total, percent: total ? Math.round(done / total * 100) : 0 };
}

export function habitDatesAfterToggle(habit: Habit, date: string, done: boolean): string[] {
  const values = (habit.completedDates || []).filter(value => dateKey(value) !== date);
  if (done) values.push(date);
  return values.sort();
}

export function activityLogsAfterValue(activity: Activity, date: string, value: number, note?: string): ActivityLog[] {
  const existing = (activity.logs || []).find(log => dateKey(log.date) === date);
  const logs = (activity.logs || []).filter(log => dateKey(log.date) !== date);
  if (value > 0) { const nextNote = note === undefined ? existing?.note : note.trim() || undefined; logs.push({ date, value, ...(nextNote ? { note: nextNote } : {}) }); }
  return logs.sort((left, right) => left.date.localeCompare(right.date));
}

export function parseMilestones(value: string, existing: Milestone[] = [], goalId = 'new'): Milestone[] {
  const seen = new Set<string>();
  return value.split('\n').flatMap(line => {
    const title = line.trim(); const key = developmentNameKey(title); if (!key || seen.has(key)) return []; seen.add(key);
    const previous = existing.find(item => developmentNameKey(item.title) === key);
    return [previous ? { ...previous, title } : { id: aiMilestoneId(goalId, title), title, completed: false }];
  });
}

export function developmentNumber(value: string, allowZero = false): number | null {
  if (!value.trim()) return null; const number = Number(value);
  if (!Number.isFinite(number) || number < (allowZero ? 0 : 0.01) || number > 99999999.99 || Math.abs(number * 100 - Math.round(number * 100)) > 0.000001) return null;
  return number;
}
