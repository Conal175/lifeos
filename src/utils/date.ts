import { addDays } from 'date-fns';

export const APP_TIME_ZONE = 'Asia/Ho_Chi_Minh';

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});
const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: APP_TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find(item => item.type === type)?.value || '00';
}

/** Calendar date in Vietnam, regardless of the browser timezone. */
export function getLocalDateString(date: Date = new Date()): string {
  const parts = dateFormatter.formatToParts(date);
  return `${part(parts, 'year')}-${part(parts, 'month')}-${part(parts, 'day')}`;
}

export function getLocalTimeString(date: Date = new Date()): string {
  const parts = timeFormatter.formatToParts(date);
  return `${part(parts, 'hour')}:${part(parts, 'minute')}:${part(parts, 'second')}`;
}

export function getLocalDateTimeString(date: Date = new Date()): string {
  return `${getLocalDateString(date)}T${getLocalTimeString(date)}`;
}

/** Parse a calendar date without interpreting YYYY-MM-DD as UTC. */
export function parseLocalDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  const date = value.split('T')[0];
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function calendarDate(value: string | Date): string {
  if (value instanceof Date) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  return value.split('T')[0];
}

export function parseToLocalDateString(dateString: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return dateString;
  return getLocalDateString(new Date(dateString));
}

export function todayDate(): Date {
  return parseLocalDate(getLocalDateString());
}

export function isSameDay(date1: Date, date2: Date): boolean {
  return getLocalDateString(date1) === getLocalDateString(date2);
}

export function getDaysAgo(days: number): Date {
  return addDays(todayDate(), -days);
}

export function getDaysFromNow(days: number): Date {
  return addDays(todayDate(), days);
}

export function isDateOverdue(date: string | null | undefined, today = getLocalDateString()): boolean {
  return Boolean(date && calendarDate(date) < today);
}

export function calculateStreak(completedDates: string[]): number {
  if (!completedDates?.length) return 0;
  const dates = new Set(completedDates.map(calendarDate));
  const today = getLocalDateString();
  const yesterday = calendarDate(getDaysAgo(1));
  if (!dates.has(today) && !dates.has(yesterday)) return 0;
  let checkDate = dates.has(today) ? todayDate() : getDaysAgo(1);
  let streak = 0;
  while (dates.has(calendarDate(checkDate))) {
    streak++;
    checkDate = addDays(checkDate, -1);
  }
  return streak;
}

export function formatDisplayDate(dateString: string, locale: string = 'vi-VN'): string {
  return parseLocalDate(dateString).toLocaleDateString(locale, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatLocalDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const [day, time] = getLocalDateTimeString(date).split('T');
  return `${day.split('-').reverse().join('/')} ${time.slice(0, 5)}`;
}
