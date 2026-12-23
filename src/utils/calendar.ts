import { addDays, differenceInCalendarDays } from 'date-fns';
import type { Event } from '../types';
import { calendarDate, getLocalDateString, getLocalTimeString, parseLocalDate } from './date';
import { recurrenceDate } from '../../shared/google-calendar';

const hasOffset = (value: string) => /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);

export function eventDate(value: string): string {
  return hasOffset(value) ? getLocalDateString(new Date(value)) : calendarDate(value);
}

export function eventTime(value: string | undefined, fallback: string): string {
  if (!value?.includes('T')) return fallback;
  return hasOffset(value) ? getLocalTimeString(new Date(value)).slice(0, 5) : value.split('T')[1].slice(0, 5);
}

export function getEventOccurrence(event: Pick<Event, 'startDate' | 'endDate' | 'recurring' | 'googleEventId'>, target: string | Date): { start: string; end: string } | null {
  const targetDate = typeof target === 'string' ? eventDate(target) : calendarDate(target);
  if (!event.startDate) return null;
  const startDate = eventDate(event.startDate);
  const endDate = event.endDate ? eventDate(event.endDate) : startDate;
  if (event.googleEventId && event.startDate.includes('T') && event.endDate?.includes('T') && eventTime(event.endDate, '') === '00:00' && endDate > startDate && targetDate === endDate) return null;
  const duration = Math.max(0, differenceInCalendarDays(parseLocalDate(endDate), parseLocalDate(startDate)));
  if (targetDate >= startDate && targetDate <= endDate) return { start: startDate, end: endDate };
  if (!event.recurring || targetDate <= startDate) return null;
  if (event.recurring.startsWith('RRULE:')) { const rules = event.recurring.split('\n'); return rules.some(rule => recurrenceDate(rule, startDate, targetDate)) ? { start: targetDate, end: calendarDate(addDays(parseLocalDate(targetDate), duration)) } : null; }
  const [rule, until] = event.recurring.split('|');
  if (until && targetDate > until) return null;
  const targetLocal = parseLocalDate(targetDate);
  const base = parseLocalDate(startDate);
  const check = (date: Date) => {
    if (rule === 'daily') return true;
    if (rule === 'weekly') return date.getDay() === base.getDay();
    if (rule === 'biweekly') return date.getDay() === base.getDay() && Math.floor(differenceInCalendarDays(date, base) / 7) % 2 === 0;
    if (rule === 'weekdays') return date.getDay() >= 1 && date.getDay() <= 5;
    if (rule === 'yearly') return date.getMonth() === base.getMonth() && date.getDate() === Math.min(base.getDate(), new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate());
    if (rule === 'monthly') return date.getDate() === Math.min(base.getDate(), new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate());
    if (rule.startsWith('weekly_custom:')) return rule.split(':')[1].split(',').map(Number).includes(date.getDay());
    return false;
  };
  for (let offset = 0; offset <= duration; offset++) {
    const occurrence = addDays(targetLocal, -offset);
    const occurrenceDate = calendarDate(occurrence);
    if (occurrenceDate >= startDate && (!until || occurrenceDate <= until) && check(occurrence)) return { start: occurrenceDate, end: calendarDate(addDays(occurrence, duration)) };
  }
  return null;
}

export function eventDayMinutes(event: Pick<Event, 'startDate' | 'endDate' | 'recurring' | 'googleEventId'>, target: string | Date) {
  const day = typeof target === 'string' ? eventDate(target) : calendarDate(target);
  const occurrence = getEventOccurrence(event, day);
  if (!occurrence) return null;
  if (!event.startDate.includes('T') && !('isTask' in event && event.isTask)) return { start: 0, end: 1440 };
  const startPart = eventTime(event.startDate, '08:00');
  const endPart = event.endDate?.includes('T') ? eventTime(event.endDate, '') : '';
  const toMinutes = (time: string) => { const [hour, minute] = time.split(':').map(Number); return hour * 60 + (minute || 0); };
  const start = day === occurrence.start ? toMinutes(startPart) : 0;
  const end = day === occurrence.end ? endPart ? toMinutes(endPart) : start + 60 : 1440;
  return { start, end: Math.max(start, end) };
}

export function eventTimeRange(event: Pick<Event, 'startDate' | 'endDate' | 'recurring' | 'googleEventId'>, target: string | Date): string {
  if (!event.startDate.includes('T') && !('isTask' in event && event.isTask)) return 'Cả ngày';
  const minutes = eventDayMinutes(event, target);
  if (!minutes) return '';
  const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  return `${clock(minutes.start)} - ${clock(minutes.end)}`;
}
