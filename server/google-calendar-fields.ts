import { googleColorId, googleRecurrence, recurrenceDate, type GoogleCalendarEventFields } from '../shared/google-calendar.js';

export const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
export class FieldError extends Error {}
function fail(message: string): never { throw new FieldError(message); }
const email = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validUrl = (value: unknown) => { if (typeof value !== 'string') return false; try { const url = new URL(value); return url.protocol === 'https:'; } catch { return false; } };

export function fields(value: Record<string, unknown>, creation = false): GoogleCalendarEventFields {
  const patch: GoogleCalendarEventFields = {};
  for (const field of ['title', 'description', 'startDate', 'endDate', 'startTime', 'endTime', 'location', 'timeZone', 'color', 'colorId', 'calendarId', 'destinationCalendarId', 'localId', 'etag'] as const) {
    const item = value[field]; if (item === undefined) continue; if (item === null && field === 'etag') { patch.etag = null; continue; } if (typeof item !== 'string') fail('Trường sự kiện Google không hợp lệ.');
    if (field === 'title' && (!item.trim() || item.trim().length > 1024)) fail('Tiêu đề phải có từ 1 đến 1.024 ký tự.');
    if (field === 'description' && item.length > 8192) fail('Ghi chú không được quá 8.192 ký tự.');
    if (field === 'location' && item.length > 1024) fail('Địa điểm không được quá 1.024 ký tự.');
    if (['calendarId', 'destinationCalendarId', 'localId', 'etag'].includes(field) && item.length > 1024) fail('Mã lịch hoặc sự kiện quá dài.');
    if (field === 'timeZone' && item) { try { new Intl.DateTimeFormat('en', { timeZone: item }).format(); } catch { fail('Múi giờ không hợp lệ.'); } }
    if (field === 'color' && item && !/^#[0-9a-f]{6}$/i.test(item)) fail('Màu sự kiện không hợp lệ.');
    if (field === 'colorId' && item && !/^(?:[1-9]|10|11)$/.test(item)) fail('Mã màu Google không hợp lệ.');
    patch[field] = field === 'title' ? item.trim() : item;
  }
  for (const field of ['allDay', 'guestsCanInviteOthers', 'guestsCanModify', 'guestsCanSeeOtherGuests', 'addConference', 'notifyGuests'] as const) if (value[field] !== undefined) { if (typeof value[field] !== 'boolean') fail('Tùy chọn sự kiện không hợp lệ.'); patch[field] = value[field]; }
  if (value.transparency !== undefined) { if (value.transparency !== 'opaque' && value.transparency !== 'transparent') fail('Trạng thái bận/rảnh không hợp lệ.'); patch.transparency = value.transparency; }
  if (value.visibility !== undefined) { if (!['default', 'public', 'private', 'confidential'].includes(String(value.visibility))) fail('Quyền riêng tư không hợp lệ.'); patch.visibility = value.visibility as GoogleCalendarEventFields['visibility']; }
  if (value.scope !== undefined) { if (!['this', 'all', 'future'].includes(String(value.scope))) fail('Phạm vi lặp không hợp lệ.'); patch.scope = value.scope as GoogleCalendarEventFields['scope']; }
  if (value.attendees !== undefined) { if (!Array.isArray(value.attendees) || value.attendees.length > 100) fail('Khách mời không hợp lệ (tối đa 100).'); patch.attendees = value.attendees.map(item => { if (!object(item) || typeof item.email !== 'string' || !email(item.email) || item.email.length > 254) fail('Email khách mời không hợp lệ.'); if (item.optional !== undefined && typeof item.optional !== 'boolean') fail('Tùy chọn khách mời không hợp lệ.'); return { email: item.email, ...(typeof item.displayName === 'string' ? { displayName: item.displayName.slice(0, 200) } : {}), ...(typeof item.optional === 'boolean' ? { optional: item.optional } : {}) }; }); }
  if (value.reminders !== undefined) { if (!object(value.reminders) || typeof value.reminders.useDefault !== 'boolean' || value.reminders.overrides !== undefined && !Array.isArray(value.reminders.overrides)) fail('Nhắc nhở không hợp lệ.'); const overrides = value.reminders.overrides as unknown[] | undefined; if (overrides && overrides.length > 5) fail('Tối đa 5 nhắc nhở.'); patch.reminders = { useDefault: value.reminders.useDefault, ...(overrides ? { overrides: overrides.map(item => { if (!object(item) || !['popup', 'email'].includes(String(item.method)) || !Number.isInteger(item.minutes) || Number(item.minutes) < 0 || Number(item.minutes) > 40320) fail('Thời gian hoặc loại nhắc nhở không hợp lệ.'); return { method: item.method as 'popup' | 'email', minutes: Number(item.minutes) }; }) } : {}) }; }
  if (value.recurrence !== undefined) { if (!Array.isArray(value.recurrence) || value.recurrence.length > 20 || value.recurrence.some(item => typeof item !== 'string' || item.length > 1024 || !/^(?:RRULE|RDATE|EXDATE|EXRULE):/i.test(item))) fail('Chu kỳ lặp không hợp lệ.'); patch.recurrence = value.recurrence as string[]; }
  if (value.recurring !== undefined) { if (value.recurring !== null && (typeof value.recurring !== 'string' || value.recurring.length > 4096)) fail('Chu kỳ lặp không hợp lệ.'); patch.recurring = value.recurring as string | null; }
  if (value.attachments !== undefined) { if (!Array.isArray(value.attachments) || value.attachments.length > 25) fail('Tệp đính kèm không hợp lệ.'); patch.attachments = value.attachments.map(item => { if (!object(item) || !validUrl(item.fileUrl)) fail('Tệp đính kèm phải có URL HTTPS hợp lệ.'); return { fileUrl: String(item.fileUrl), ...(typeof item.title === 'string' ? { title: item.title.slice(0, 1024) } : {}), ...(typeof item.mimeType === 'string' ? { mimeType: item.mimeType } : {}), ...(typeof item.fileId === 'string' ? { fileId: item.fileId } : {}) }; }); }
  if (creation && !patch.title) fail('Tiêu đề sự kiện là bắt buộc.');
  if (creation && !patch.startDate) fail('Ngày bắt đầu sự kiện là bắt buộc.');
  return patch;
}

export function providerFields(patch: GoogleCalendarEventFields): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [field, google] of Object.entries({ title: 'summary', description: 'description', location: 'location', attendees: 'attendees', reminders: 'reminders', transparency: 'transparency', visibility: 'visibility', guestsCanInviteOthers: 'guestsCanInviteOthers', guestsCanModify: 'guestsCanModify', guestsCanSeeOtherGuests: 'guestsCanSeeOtherGuests', attachments: 'attachments' })) if (patch[field as keyof GoogleCalendarEventFields] !== undefined) body[google] = patch[field as keyof GoogleCalendarEventFields];
  if (patch.colorId !== undefined) body.colorId = patch.colorId || null;
  else if (patch.color !== undefined) { const color = googleColorId(patch.color); if (color) body.colorId = color; }
  if (patch.recurrence !== undefined) body.recurrence = patch.recurrence.length ? patch.recurrence : null;
  else if (patch.recurring !== undefined) body.recurrence = patch.recurring ? googleRecurrence(patch.recurring, patch.startDate, patch.allDay) || null : null;
  if (patch.addConference) body.conferenceData = { createRequest: { requestId: `lifeos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  return body;
}

function dateRule(rule: string, target: string, before: boolean): string | null { const colon = rule.indexOf(':'); if (colon < 0) return null; const head = rule.slice(0, colon); const values = rule.slice(colon + 1).split(',').filter(value => { const code = value.slice(0, 8); return before ? code <= target.replace(/-/g, '') : code >= target.replace(/-/g, ''); }); return values.length ? `${head}:${values.join(',')}` : null; }
export function stripRecurrenceRules(rules: unknown): string[] { return Array.isArray(rules) ? rules.filter((item): item is string => typeof item === 'string').filter(item => !item.startsWith('EXRULE')) : []; }
export function recurrenceUntil(rules: unknown, previousDate: string, originalDateTime?: string): string[] { return stripRecurrenceRules(rules).flatMap(rule => { if (rule.startsWith('RDATE') || rule.startsWith('EXDATE')) { const value = dateRule(rule, previousDate, true); return value ? [value] : []; } if (!rule.startsWith('RRULE:')) return [rule]; const parts = rule.slice(6).split(';').filter(part => !/^(?:COUNT|UNTIL)=/.test(part)); const instant = originalDateTime ? new Date(new Date(originalDateTime).getTime() - 1000) : null; const until = instant && Number.isFinite(instant.getTime()) ? instant.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '') : previousDate.replace(/-/g, ''); return [`RRULE:${parts.join(';')};UNTIL=${until}`]; }); }
export function futureRules(rules: unknown, start: string, target: string): string[] {
  if (!Array.isArray(rules)) return [];
  return rules.filter((item): item is string => typeof item === 'string').flatMap(rule => { if (rule.startsWith('RDATE') || rule.startsWith('EXDATE')) { const value = dateRule(rule, target, false); return value ? [value] : []; } if (rule.startsWith('EXRULE')) fail('Không thể chia chuỗi có quy tắc loại trừ phức tạp. Hãy sửa toàn bộ chuỗi.'); if (!rule.startsWith('RRULE:')) return [rule]; const parts = rule.slice(6).split(';'); const count = parts.find(item => item.startsWith('COUNT='))?.slice(6); if (!count) return rule; const frequency = parts.find(item => item.startsWith('FREQ='))?.slice(5); if (!['DAILY','WEEKLY','MONTHLY','YEARLY'].includes(frequency || '')) fail('Không thể chia chuỗi có quy tắc lặp phức tạp. Hãy sửa toàn bộ chuỗi hoặc mở Google Calendar.'); const base = new Date(`${start}T00:00:00Z`); const end = new Date(`${target}T00:00:00Z`); if (!Number.isFinite(base.getTime()) || !Number.isFinite(end.getTime()) || end < base) fail('Không thể xác định ngày chia chuỗi.'); const days = Math.round((end.getTime() - base.getTime()) / 86400000); if (days > 36525) fail('Chuỗi lặp quá dài để chia an toàn. Hãy mở Google Calendar.'); const uncounted = `RRULE:${parts.filter(item => !item.startsWith('COUNT=')).join(';')}`; let used = 0; for (let offset = 0; offset < days; offset++) { const date = new Date(base.getTime() + offset * 86400000).toISOString().slice(0, 10); if (recurrenceDate(uncounted, start, date)) used++; } const remaining = Number(count) - used; if (remaining < 1) fail('Chuỗi lặp không còn lần nào sau ngày này.'); return `${uncounted};COUNT=${remaining}`; });
}
