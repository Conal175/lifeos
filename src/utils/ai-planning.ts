import { addDays, addMonths, differenceInCalendarDays } from 'date-fns';
import type { Event, Task } from '../types';
import { calendarDate, getLocalDateString, parseLocalDate } from './date';
import { eventDate, eventDayMinutes, eventTime } from './calendar';
import { roundMoney } from './finance';
import { isAiDate, type AiSlot } from '../../shared/ai-actions';

export interface CalendarInterval { start: number; end: number; title: string; source: string }
export interface FinanceScenarioInput { kind: 'savings' | 'debt'; remaining: number; monthly: number; deadline?: string }
export interface FinanceScenario { label: string; monthly: number; months: number; estimatedDate: string; deadline?: string; meetsDeadline?: boolean; monthlyToDeadline?: number }

export function normalizeAiTitle(value: string): string { return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi'); }
export function uniqueAiTitles(values: string[], existing: string[] = []): string[] {
  const seen = new Set(existing.map(normalizeAiTitle));
  return values.filter(value => { const key = normalizeAiTitle(value); if (!key || seen.has(key)) return false; seen.add(key); return true; }).map(value => value.trim());
}

// Stable, UUID-shaped IDs make a retry or a regenerated identical suggestion safe. Not a security identifier.
export function aiRecordId(scope: string): string {
  let a = 0x811c9dc5; let b = 0x9e3779b9; let c = 0x85ebca6b; let d = 0xc2b2ae35;
  for (const char of scope.normalize('NFC')) {
    const code = char.codePointAt(0) || 0;
    a = Math.imul(a ^ code, 0x01000193); b = Math.imul(b ^ code, 0x5bd1e995); c = Math.imul(c ^ code, 0x27d4eb2d); d = Math.imul(d ^ code, 0x165667b1);
  }
  const hex = (value: number) => (value >>> 0).toString(16).padStart(8, '0');
  const raw = hex(a) + hex(b) + hex(c) + hex(d);
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-5${raw.slice(13, 16)}-${((parseInt(raw.slice(16, 17), 16) & 3) | 8).toString(16)}${raw.slice(17, 20)}-${raw.slice(20)}`;
}

export function aiSubtaskId(source: string, title: string): string { return `s-${aiRecordId(`${source}|${normalizeAiTitle(title)}`)}`; }
export function aiMilestoneId(source: string, title: string): string { return `m-${aiRecordId(`${source}|${normalizeAiTitle(title)}`)}`; }

export const minutesOf = (value: string): number => { if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return NaN; const [hour, minute] = value.split(':').map(Number); return hour * 60 + minute; };
export const clockOf = (value: number): string => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;

function recurrenceStarts(event: Event, date: string): boolean {
  const base = eventDate(event.startDate);
  if (date === base) return true;
  if (!event.recurring || date < base) return false;
  const [rule, until] = event.recurring.split('|');
  if (until && date > until) return false;
  const current = parseLocalDate(date); const anchor = parseLocalDate(base);
  if (rule === 'daily') return true;
  if (rule === 'weekly') return current.getDay() === anchor.getDay();
  if (rule === 'monthly') return current.getDate() === Math.min(anchor.getDate(), new Date(current.getFullYear(), current.getMonth() + 1, 0).getDate());
  if (rule.startsWith('weekly_custom:')) return rule.split(':')[1].split(',').map(Number).includes(current.getDay());
  return false;
}

export function calendarIntervals(events: Event[], tasks: Task[], date: string): CalendarInterval[] {
  const intervals: CalendarInterval[] = [];
  for (const event of events) {
    const base = eventDate(event.startDate); const end = event.endDate ? eventDate(event.endDate) : base;
    const span = differenceInCalendarDays(parseLocalDate(end), parseLocalDate(base));
    if (event.recurring && span > 0) {
      for (let offset = 0; offset <= span; offset++) {
        const candidateDate = addDays(parseLocalDate(date), -offset);
        if (!recurrenceStarts(event, calendarDate(candidateDate))) continue;
        const start = offset === 0 ? minutesOf(eventTime(event.startDate, '08:00')) : 0;
        const finish = offset === span ? event.endDate?.includes('T') ? minutesOf(eventTime(event.endDate, '09:00')) : 60 : 1440;
        if (finish > start) intervals.push({ start, end: finish, title: event.title, source: event.id });
      }
    } else {
      const range = eventDayMinutes(event, date);
      if (range && range.end > range.start) intervals.push({ ...range, title: event.title, source: event.id });
    }
  }
  for (const task of tasks) {
    for (const subtask of task.subtasks || []) {
      if (subtask.completed || subtask.status === 'done' || !subtask.dueDate || eventDate(subtask.dueDate) !== date || !subtask.startTime || !subtask.endTime) continue;
      const start = minutesOf(subtask.startTime); const end = minutesOf(subtask.endTime);
      if (end > start) intervals.push({ start, end, title: subtask.title || task.title, source: `task:${task.id}:${subtask.id}` });
    }
  }
  return intervals.sort((a, b) => a.start - b.start);
}

export function findCalendarConflicts(events: Event[], tasks: Task[], slot: Pick<AiSlot, 'date' | 'start' | 'end'>, ignoreId?: string): CalendarInterval[] {
  const start = minutesOf(slot.start); const end = minutesOf(slot.end);
  if (!isAiDate(slot.date) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [{ start, end, title: 'Ngày hoặc giờ không hợp lệ; giờ kết thúc phải sau giờ bắt đầu.', source: 'invalid' }];
  return calendarIntervals(events, tasks, slot.date).filter(interval => interval.source !== ignoreId && start < interval.end && end > interval.start);
}

export function getAvailableAiSlots(events: Event[], tasks: Task[], date: string, duration: number, limit = 8): AiSlot[] {
  if (!isAiDate(date) || !Number.isInteger(duration) || duration < 15 || duration > 240) return [];
  const busy = calendarIntervals(events, tasks, date);
  const result: AiSlot[] = [];
  let cursor = 7 * 60;
  for (const interval of busy) {
    if (interval.end <= cursor) continue;
    if (interval.start > cursor) while (cursor + duration <= Math.min(interval.start, 23 * 60) && result.length < limit) { result.push({ date, start: clockOf(cursor), end: clockOf(cursor + duration) }); cursor += duration; }
    cursor = Math.max(cursor, interval.end);
  }
  while (cursor + duration <= 23 * 60 && result.length < limit) { result.push({ date, start: clockOf(cursor), end: clockOf(cursor + duration) }); cursor += duration; }
  return result;
}

export function calculateFinanceScenarios(input: FinanceScenarioInput, today = getLocalDateString()): FinanceScenario[] {
  const remaining = roundMoney(input.remaining); const monthly = roundMoney(input.monthly);
  if (!Number.isFinite(remaining) || remaining < 0 || !Number.isFinite(monthly) || monthly <= 0) return [];
  const deadline = input.deadline && /^\d{4}-\d{2}-\d{2}$/.test(input.deadline) ? input.deadline : undefined;
  const days = deadline ? differenceInCalendarDays(parseLocalDate(deadline), parseLocalDate(today)) : undefined;
  const monthsToDeadline = days !== undefined && days > 0 ? Math.ceil(days / 30) : undefined;
  const monthlyToDeadline = monthsToDeadline ? Math.ceil(remaining / monthsToDeadline) : undefined;
  const amounts = [...new Set([Math.max(1, roundMoney(monthly * 0.75)), monthly, roundMoney(monthly * 1.25)])].sort((a, b) => a - b);
  return amounts.map((amount, index) => {
    const months = remaining === 0 ? 0 : Math.ceil(remaining / amount);
    const estimatedDate = calendarDate(addMonths(parseLocalDate(today), months));
    return { label: index === 0 ? 'Nhẹ hơn' : index === amounts.length - 1 ? 'Nhanh hơn' : 'Kế hoạch của bạn', monthly: amount, months, estimatedDate, ...(deadline ? { deadline } : {}), ...(deadline ? { meetsDeadline: estimatedDate <= deadline } : {}), ...(monthlyToDeadline !== undefined ? { monthlyToDeadline } : {}) };
  });
}

export function describeScenario(scenario: FinanceScenario, kind: FinanceScenarioInput['kind']): string {
  const currency = (value: number) => `${value.toLocaleString('vi-VN')} ₫`;
  const date = (value: string) => value.split('-').reverse().join('/');
  return `${scenario.label}: ${currency(scenario.monthly)}/tháng; ${scenario.months} tháng; ${kind === 'debt' ? 'dự kiến trả hết' : 'dự kiến đạt mục tiêu'} ${date(scenario.estimatedDate)}${scenario.deadline ? `; hạn ${date(scenario.deadline)} (${scenario.meetsDeadline ? 'đạt hạn' : 'trễ hạn'})` : ''}${scenario.monthlyToDeadline !== undefined ? `; cần tối thiểu khoảng ${currency(scenario.monthlyToDeadline)}/tháng theo hạn` : ''}.`;
}
