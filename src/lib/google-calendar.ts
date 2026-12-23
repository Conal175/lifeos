import type { GoogleCalendarConnectResult, GoogleCalendarEventPatch, GoogleCalendarStatus, GoogleCalendarSyncResult, GoogleCalendarUpdateResult } from '../../shared/google-calendar';
import { getSession } from './supabase';

const path = '/api/google-calendar';
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export class GoogleCalendarRequestError extends Error { constructor(message: string, public code?: string, public status?: number) { super(message); this.name = 'GoogleCalendarRequestError'; } }

async function request(method: 'GET' | 'POST', action?: 'connect' | 'complete' | 'sync' | 'disconnect' | 'update_event', payload?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const session = await getSession();
  if (!session?.access_token) throw new Error('Bạn cần đăng nhập Life OS để kết nối Google Calendar.');
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 55_000);
  try {
    const response = await fetch(path, { method, credentials: 'same-origin', headers: { Accept: 'application/json', Authorization: `Bearer ${session.access_token}`, ...(action ? { 'Content-Type': 'application/json' } : {}) }, ...(action ? { body: JSON.stringify({ action, ...payload }) } : {}), signal: controller.signal });
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error(response.status === 404 ? 'Không tìm thấy API Google Calendar. Hãy triển khai bản mới nhất của Life OS.' : 'API Google Calendar không trả JSON hợp lệ. Vui lòng thử lại.');
    const data = await response.json();
    if (!response.ok) throw new GoogleCalendarRequestError(object(data) && typeof data.error === 'string' ? data.error : 'Không thể kết nối Google Calendar. Vui lòng thử lại.', object(data) && typeof data.code === 'string' ? data.code : undefined, response.status);
    if (!object(data)) throw new Error('API Google Calendar trả dữ liệu không hợp lệ. Vui lòng thử lại.');
    return data;
  } catch (error) { if (controller.signal.aborted) throw new Error('Google Calendar không phản hồi kịp thời. Vui lòng thử lại.'); if (error instanceof Error && error.message) throw error; throw new Error('Không thể kết nối API Google Calendar. Vui lòng kiểm tra mạng.'); }
  finally { clearTimeout(timer); }
}
function status(data: Record<string, unknown>): GoogleCalendarStatus {
  if (typeof data.configured !== 'boolean' || typeof data.connected !== 'boolean') throw new Error('API Google Calendar trả trạng thái không hợp lệ. Vui lòng thử lại.');
  return { configured: data.configured, connected: data.connected, ...(typeof data.canEdit === 'boolean' ? { canEdit: data.canEdit } : {}), ...(typeof data.googleEmail === 'string' ? { googleEmail: data.googleEmail } : {}), ...(typeof data.calendarId === 'string' ? { calendarId: data.calendarId } : {}), ...(typeof data.calendarName === 'string' ? { calendarName: data.calendarName } : {}), ...(typeof data.timeZone === 'string' ? { timeZone: data.timeZone } : {}), ...(typeof data.lastSyncedAt === 'string' || data.lastSyncedAt === null ? { lastSyncedAt: data.lastSyncedAt } : {}), ...(typeof data.lastError === 'string' || data.lastError === null ? { lastError: data.lastError } : {}) };
}

export async function getGoogleCalendarStatus(): Promise<GoogleCalendarStatus> { return status(await request('GET')); }
export async function connectGoogleCalendar(): Promise<GoogleCalendarConnectResult> { const data = await request('POST', 'connect'); if (typeof data.url !== 'string') throw new Error('Google không trả đường dẫn kết nối hợp lệ.'); const url = new URL(data.url); if (url.protocol !== 'https:' || url.hostname !== 'accounts.google.com') throw new Error('Đường dẫn kết nối Google không hợp lệ.'); return { url: url.toString() }; }
export async function completeGoogleCalendar(): Promise<GoogleCalendarStatus> { return status(await request('POST', 'complete')); }
export async function syncGoogleCalendar(): Promise<GoogleCalendarSyncResult> { const data = await request('POST', 'sync'); const base = status(data); if (typeof data.synced !== 'number' || typeof data.removed !== 'number') throw new Error('Google Calendar không trả kết quả đồng bộ hợp lệ.'); return { ...base, synced: data.synced, removed: data.removed }; }
export async function disconnectGoogleCalendar(): Promise<GoogleCalendarStatus> { return status(await request('POST', 'disconnect')); }
export async function updateGoogleCalendarEvent(patch: GoogleCalendarEventPatch): Promise<GoogleCalendarUpdateResult> { const data = await request('POST', 'update_event', { eventId: patch.eventId, ...(patch.title !== undefined ? { title: patch.title } : {}), ...(patch.description !== undefined ? { description: patch.description } : {}), ...(patch.startDate !== undefined ? { startDate: patch.startDate } : {}), ...(patch.endDate !== undefined ? { endDate: patch.endDate } : {}), ...(patch.startTime !== undefined ? { startTime: patch.startTime } : {}), ...(patch.endTime !== undefined ? { endTime: patch.endTime } : {}), ...(patch.allDay !== undefined ? { allDay: patch.allDay } : {}), ...(patch.etag !== undefined ? { etag: patch.etag } : {}) }); if (data.updated !== true) throw new Error('Google Calendar không xác nhận thay đổi sự kiện.'); return { ...status(data), updated: true }; }
