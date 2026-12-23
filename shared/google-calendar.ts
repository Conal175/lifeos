export const GOOGLE_CALENDAR_PAST_DAYS = 90;
export const GOOGLE_CALENDAR_FUTURE_DAYS = 365;
export const GOOGLE_CALENDAR_COLOR = '#4285f4';
export const GOOGLE_CALENDAR_READ_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
export const GOOGLE_CALENDAR_EDIT_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const GOOGLE_CALENDAR_MANAGE_SCOPE = 'https://www.googleapis.com/auth/calendar';
export const GOOGLE_CALENDAR_SCOPES = ['openid', 'email', GOOGLE_CALENDAR_READ_SCOPE, GOOGLE_CALENDAR_EDIT_SCOPE, GOOGLE_CALENDAR_MANAGE_SCOPE];
export const GOOGLE_CALENDAR_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export interface GoogleCalendarInfo { id: string; summary: string; description?: string; color?: string; backgroundColor?: string; accessRole?: string; primary?: boolean; selected?: boolean; hidden?: boolean; timeZone?: string; canEdit?: boolean; canManage?: boolean }
export interface GoogleCalendarStatus { configured: boolean; connected: boolean; canEdit?: boolean; canManage?: boolean; googleEmail?: string; calendarId?: string; calendarName?: string; timeZone?: string; lastSyncedAt?: string | null; lastError?: string | null; calendars?: GoogleCalendarInfo[] }
export interface GoogleCalendarSyncResult extends GoogleCalendarStatus { synced: number; removed: number; calendarsSynced?: number; warnings?: string[] }
export interface GoogleCalendarConnectResult { url: string }
export interface GoogleCalendarAttendee { email: string; displayName?: string; optional?: boolean; responseStatus?: string; organizer?: boolean; self?: boolean; resource?: boolean }
export interface GoogleCalendarReminder { method: 'popup' | 'email'; minutes: number }
export interface GoogleCalendarReminders { useDefault: boolean; overrides?: GoogleCalendarReminder[] }
export interface GoogleCalendarAttachment { fileUrl: string; title?: string; mimeType?: string; fileId?: string }
export type GoogleCalendarScope = 'this' | 'all' | 'future';
export interface GoogleCalendarEventFields { title?: string; description?: string; startDate?: string; endDate?: string; startTime?: string; endTime?: string; allDay?: boolean; timeZone?: string; location?: string; attendees?: GoogleCalendarAttendee[]; reminders?: GoogleCalendarReminders; transparency?: 'opaque' | 'transparent'; visibility?: 'default' | 'public' | 'private' | 'confidential'; color?: string; colorId?: string; recurrence?: string[]; recurring?: string | null; guestsCanInviteOthers?: boolean; guestsCanModify?: boolean; guestsCanSeeOtherGuests?: boolean; attachments?: GoogleCalendarAttachment[]; addConference?: boolean; notifyGuests?: boolean; scope?: GoogleCalendarScope; calendarId?: string; destinationCalendarId?: string; etag?: string | null; localId?: string }
export interface GoogleCalendarEventPatch extends GoogleCalendarEventFields { eventId: string }
export interface GoogleCalendarEventInput extends GoogleCalendarEventFields { title: string; startDate: string; endDate?: string; startTime?: string; endTime?: string }
export interface GoogleCalendarUpdateResult extends GoogleCalendarStatus { updated: boolean; eventId?: string; calendarId?: string; localId?: string }
export interface GoogleCalendarCreateResult extends GoogleCalendarStatus { created: boolean; eventId: string; calendarId: string; localId?: string }
export interface GoogleCalendarDeleteResult extends GoogleCalendarStatus { deleted: boolean }
export interface GoogleCalendarSearchResult extends GoogleCalendarStatus { events: Record<string, unknown>[]; warnings?: string[] }
export interface GoogleCalendarCalendarResult extends GoogleCalendarStatus { saved: boolean; calendarId?: string }

export const GOOGLE_EVENT_COLORS: Record<string, string> = { '1': '#a4bdfc', '2': '#7ae7bf', '3': '#dbadff', '4': '#ff887c', '5': '#fbd75b', '6': '#ffb878', '7': '#46d6db', '8': '#e1e1e1', '9': '#5484ed', '10': '#51b749', '11': '#dc2127' };
export function googleEventColor(id?: string | null): string | undefined { return id && GOOGLE_EVENT_COLORS[id] ? GOOGLE_EVENT_COLORS[id] : undefined; }
export function googleColorId(color?: string | null): string | undefined { if (!color) return undefined; const value = color.toLowerCase(); const exact = Object.keys(GOOGLE_EVENT_COLORS).find(id => GOOGLE_EVENT_COLORS[id] === value); if (exact) return exact; if (value === '#4285f4' || value === '#6366f1') return '9'; if (value === '#8b5cf6' || value === '#ec4899') return '3'; if (value === '#f43f5e') return '4'; if (value === '#f97316') return '6'; if (value === '#eab308') return '5'; if (value === '#22c55e') return '10'; if (value === '#06b6d4') return '7'; return undefined; }

const weekCodes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const dateCode = (value: string) => value.replace(/-/g, '');
export function googleRecurrence(recurring?: string | null, _startDate?: string, allDay = false): string[] | undefined {
  if (!recurring) return undefined;
  if (recurring.startsWith('RRULE:') || recurring.startsWith('RDATE') || recurring.startsWith('EXDATE')) return recurring.split('\n').filter(Boolean);
  const [rule, end] = recurring.split('|'); const parts: string[] = [];
  if (rule === 'daily') parts.push('FREQ=DAILY');
  else if (rule === 'weekly') parts.push('FREQ=WEEKLY');
  else if (rule === 'biweekly') parts.push('FREQ=WEEKLY', 'INTERVAL=2');
  else if (rule === 'weekdays') parts.push('FREQ=WEEKLY', 'BYDAY=MO,TU,WE,TH,FR');
  else if (rule === 'monthly') parts.push('FREQ=MONTHLY');
  else if (rule === 'yearly') parts.push('FREQ=YEARLY');
  else if (rule.startsWith('weekly_custom:')) { const days = rule.slice(14).split(',').map(Number).filter(day => day >= 0 && day <= 6); if (days.length) parts.push('FREQ=WEEKLY', `BYDAY=${days.map(day => weekCodes[day]).join(',')}`); }
  if (!parts.length) return undefined;
  if (end && /^\d{4}-\d{2}-\d{2}$/.test(end)) parts.push(`UNTIL=${dateCode(end)}${allDay ? '' : 'T165959Z'}`);
  return [`RRULE:${parts.join(';')}`];
}
export function localRecurrence(rules?: string[] | null): string | null {
  if (!rules?.length) return null;
  const rule = rules.find(item => item.startsWith('RRULE:')); if (!rule) return null;
  const parts = Object.fromEntries(rule.slice(6).split(';').map(item => { const [key, value] = item.split('='); return [key, value]; }));
  const frequency = parts.FREQ; const interval = Number(parts.INTERVAL || 1); const days = parts.BYDAY?.split(',');
  const end = parts.UNTIL?.match(/^(\d{4})(\d{2})(\d{2})/); const until = end ? `${end[1]}-${end[2]}-${end[3]}` : '';
  let local = '';
  if (frequency === 'DAILY' && interval === 1 && !parts.COUNT) local = 'daily';
  else if (frequency === 'WEEKLY' && interval === 1 && !parts.COUNT && !days) local = 'weekly';
  else if (frequency === 'WEEKLY' && interval === 2 && !parts.COUNT && !days) local = 'biweekly';
  else if (frequency === 'WEEKLY' && interval === 1 && !parts.COUNT && days?.length === 5 && ['MO','TU','WE','TH','FR'].every(day => days.includes(day))) local = 'weekdays';
  else if (frequency === 'WEEKLY' && interval === 1 && !parts.COUNT && days?.every(day => weekCodes.includes(day))) local = `weekly_custom:${days.map(day => weekCodes.indexOf(day)).join(',')}`;
  else if (frequency === 'MONTHLY' && interval === 1 && !parts.COUNT && !parts.BYDAY && !parts.BYMONTHDAY) local = 'monthly';
  else if (frequency === 'YEARLY' && interval === 1 && !parts.COUNT && !parts.BYDAY && !parts.BYMONTHDAY) local = 'yearly';
  else return rules.join('\n');
  return `${local}${until ? `|${until}` : ''}`;
}
export function recurrenceDate(rule: string, start: string, target: string): boolean {
  if (target < start) return false;
  if (!rule.startsWith('RRULE:')) return false;
  const parts = Object.fromEntries(rule.slice(6).split(';').map(item => { const [key, value] = item.split('='); return [key, value]; }));
  const base = new Date(`${start}T00:00:00Z`); const day = new Date(`${target}T00:00:00Z`); if (Number.isNaN(base.getTime()) || Number.isNaN(day.getTime())) return false;
  const diff = Math.round((day.getTime() - base.getTime()) / 86400000); const interval = Math.max(1, Number(parts.INTERVAL || 1)); const frequency = parts.FREQ;
  const until = parts.UNTIL?.match(/^(\d{4})(\d{2})(\d{2})/); if (until && target > `${until[1]}-${until[2]}-${until[3]}`) return false;
  const days = parts.BYDAY?.split(','); const monthDays = parts.BYMONTHDAY?.split(',').map(Number); const months = parts.BYMONTH?.split(',').map(Number);
  if (months && !months.includes(day.getUTCMonth() + 1)) return false;
  if (monthDays && !monthDays.some(value => value > 0 ? day.getUTCDate() === value : day.getUTCDate() === new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate() + value + 1)) return false;
  if (days && !days.some(value => { const match = value.match(/^(-?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/); if (!match || weekCodes[day.getUTCDay()] !== match[2]) return false; if (!match[1]) return true; const ordinal = Number(match[1]); return ordinal > 0 ? Math.ceil(day.getUTCDate() / 7) === ordinal : -Math.ceil((new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate() - day.getUTCDate() + 1) / 7) === ordinal; })) return false;
  if (frequency === 'DAILY') return diff % interval === 0 && (!parts.COUNT || diff / interval + 1 <= Number(parts.COUNT));
  if (frequency === 'WEEKLY') { const startMonday = (base.getUTCDay() + 6) % 7; const week = Math.floor((diff + startMonday) / 7); if (week % interval) return false; if (!days && day.getUTCDay() !== base.getUTCDay()) return false; if (parts.COUNT) { let count = 0; for (let offset = 0; offset <= diff; offset++) { const date = new Date(base.getTime() + offset * 86400000); if (Math.floor((offset + startMonday) / 7) % interval === 0 && (days ? days.includes(weekCodes[date.getUTCDay()]) : date.getUTCDay() === base.getUTCDay())) count++; } return count <= Number(parts.COUNT); } return true; }
  if (frequency === 'MONTHLY') { const monthsDiff = (day.getUTCFullYear() - base.getUTCFullYear()) * 12 + day.getUTCMonth() - base.getUTCMonth(); if (monthsDiff % interval) return false; if (!days && !monthDays && day.getUTCDate() !== Math.min(base.getUTCDate(), new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate())) return false; return !parts.COUNT || monthsDiff / interval + 1 <= Number(parts.COUNT); }
  if (frequency === 'YEARLY') { if ((day.getUTCFullYear() - base.getUTCFullYear()) % interval) return false; if (!months && day.getUTCMonth() !== base.getUTCMonth()) return false; if (!days && !monthDays && day.getUTCDate() !== Math.min(base.getUTCDate(), new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate())) return false; return !parts.COUNT || (day.getUTCFullYear() - base.getUTCFullYear()) / interval + 1 <= Number(parts.COUNT); }
  return false;
}
