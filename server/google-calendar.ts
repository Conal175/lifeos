import type { IncomingMessage, ServerResponse } from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { GOOGLE_CALENDAR_COLOR, GOOGLE_CALENDAR_EDIT_SCOPE, GOOGLE_CALENDAR_FUTURE_DAYS, GOOGLE_CALENDAR_PAST_DAYS, GOOGLE_CALENDAR_SCOPES, type GoogleCalendarEventPatch, type GoogleCalendarStatus, type GoogleCalendarSyncResult, type GoogleCalendarUpdateResult } from '../shared/google-calendar.js';

export type GoogleCalendarEnvironment = Record<string, string | undefined>;
export type GoogleCalendarFetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export interface GoogleCalendarRequest { method?: string; headers?: Record<string, string | string[] | undefined>; body?: unknown; query?: Record<string, string>; callback?: boolean }
export interface GoogleCalendarResult { status: number; body?: Record<string, unknown>; headers?: Record<string, string> }
interface Config { clientId: string; clientSecret: string; redirectUri: string; tokenKey: string; supabaseUrl: string; supabaseKey: string }
interface Connection { user_id: string; google_email: string; calendar_id: string; calendar_name?: string | null; time_zone?: string | null; granted_scopes?: string | null; access_token_cipher: string; refresh_token_cipher: string; expires_at: string; last_synced_at?: string | null; last_error?: string | null }
interface OAuthCookie { userId: string; state: string; verifier: string; createdAt: number; code?: string }
interface GoogleEvent { id?: string; etag?: string; status?: string; summary?: string; description?: string; htmlLink?: string; locked?: boolean; start?: { date?: string; dateTime?: string; timeZone?: string }; end?: { date?: string; dateTime?: string; timeZone?: string } }

const COOKIE = 'lifeos_google_oauth';
const COOKIE_TTL = 10 * 60;
const MAX_EVENTS = 5000;
const PAGE_SIZE = 250;
const DEFAULT_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_USER = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_CALENDAR = 'https://www.googleapis.com/calendar/v3';
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const json = (status: number, body: Record<string, unknown>, headers?: Record<string, string>): GoogleCalendarResult => ({ status, body, headers: { 'Cache-Control': 'no-store', ...(headers || {}) } });

class GoogleCalendarError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); this.name = 'GoogleCalendarError'; }
}

function header(request: GoogleCalendarRequest, name: string): string { const value = request.headers?.[name] ?? request.headers?.[name.toLowerCase()]; return Array.isArray(value) ? value[0] || '' : value || ''; }
function config(env: GoogleCalendarEnvironment): Config | null {
  const clientId = env.GOOGLE_CALENDAR_CLIENT_ID?.trim() || '';
  const clientSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim() || '';
  const redirectUri = env.GOOGLE_CALENDAR_REDIRECT_URI?.trim() || '';
  const tokenKey = env.GOOGLE_CALENDAR_ENCRYPTION_KEY?.trim() || '';
  const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const supabaseKey = (env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!clientId || !clientSecret || tokenKey.length < 32 || !redirectUri || !supabaseUrl || !supabaseKey) return null;
  try { const url = new URL(redirectUri); if (url.username || url.password || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) return null; } catch { return null; }
  return { clientId, clientSecret, redirectUri, tokenKey, supabaseUrl, supabaseKey };
}
function databaseConfig(env: GoogleCalendarEnvironment) { const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, ''); const key = (env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim(); return url && key ? { url, key } : null; }
function key(value: string) { return createHash('sha256').update(value).digest(); }
function encrypt(value: string, secret: string): string { const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key(secret), iv); const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]); return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${data.toString('base64url')}`; }
function decrypt(value: string, secret: string): string { const parts = value.split('.'); if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Invalid encrypted value'); const iv = Buffer.from(parts[1], 'base64url'); const tag = Buffer.from(parts[2], 'base64url'); const data = Buffer.from(parts[3], 'base64url'); if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid encrypted value'); const decipher = createDecipheriv('aes-256-gcm', key(secret), iv); decipher.setAuthTag(tag); return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'); }
function decryptToken(value: string, secret: string): string { try { const token = decrypt(value, secret); if (!token) throw new Error('Empty token'); return token; } catch { throw new GoogleCalendarError(401, 'GOOGLE_CALENDAR_RECONNECT_REQUIRED', 'Không thể đọc token đã mã hóa. Hãy kết nối lại Google Calendar.'); } }
function equal(left: string, right: string): boolean { const a = Buffer.from(left); const b = Buffer.from(right); return a.length === b.length && timingSafeEqual(a, b); }
function cookieValue(request: GoogleCalendarRequest): string { const cookies = header(request, 'cookie'); const value = cookies.split(';').map(item => item.trim()).find(item => item.startsWith(`${COOKIE}=`)); return value ? value.slice(COOKIE.length + 1) : ''; }
function cookieHeader(value: string, redirectUri: string, clear = false): string { const secure = new URL(redirectUri).protocol === 'https:'; return `${COOKIE}=${value}; Path=/api/google-calendar; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : COOKIE_TTL}${secure ? '; Secure' : ''}`; }
function oauthCookie(request: GoogleCalendarRequest, secret: string): OAuthCookie | null { try { const value = cookieValue(request); if (!value) return null; const parsed = JSON.parse(decrypt(value, secret)); if (!object(parsed) || typeof parsed.userId !== 'string' || typeof parsed.state !== 'string' || typeof parsed.verifier !== 'string' || typeof parsed.createdAt !== 'number' || Date.now() - parsed.createdAt > COOKIE_TTL * 1000 || parsed.createdAt > Date.now() + 60_000) return null; return parsed as unknown as OAuthCookie; } catch { return null; } }

async function timed(fetcher: GoogleCalendarFetcher, url: string, init: RequestInit, timeout = 15_000): Promise<Response> { const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeout); try { return await fetcher(url, { ...init, signal: controller.signal }); } finally { clearTimeout(timer); } }
async function readJson(response: Response): Promise<unknown> { try { return await response.json(); } catch { return null; } }
async function authenticate(request: GoogleCalendarRequest, env: GoogleCalendarEnvironment, fetcher: GoogleCalendarFetcher): Promise<{ userId: string; token: string }> {
  const authorization = header(request, 'authorization'); const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!token) throw new GoogleCalendarError(401, 'GOOGLE_CALENDAR_AUTH_REQUIRED', 'Bạn cần đăng nhập Life OS để kết nối Google Calendar.');
  const db = databaseConfig(env); if (!db) throw new GoogleCalendarError(503, 'GOOGLE_CALENDAR_NOT_CONFIGURED', 'Máy chủ chưa cấu hình Supabase cho Google Calendar.');
  const response = await timed(fetcher, `${db.url}/auth/v1/user`, { headers: { apikey: db.key, Authorization: `Bearer ${token}`, Accept: 'application/json' } }, 10_000);
  const data = await readJson(response);
  if (!response.ok || !object(data) || typeof data.id !== 'string' || !data.id) throw new GoogleCalendarError(401, 'GOOGLE_CALENDAR_AUTH_REQUIRED', 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
  return { userId: data.id, token };
}
async function supabase(env: GoogleCalendarEnvironment, token: string, path: string, fetcher: GoogleCalendarFetcher, method = 'GET', body?: unknown, prefer?: string): Promise<unknown> {
  const db = databaseConfig(env); if (!db) throw new GoogleCalendarError(503, 'GOOGLE_CALENDAR_NOT_CONFIGURED', 'Máy chủ chưa cấu hình Supabase cho Google Calendar.');
  const response = await timed(fetcher, `${db.url}/rest/v1/${path}`, { method, headers: { apikey: db.key, Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(prefer ? { Prefer: prefer } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new GoogleCalendarError(response.status >= 500 ? 502 : response.status, 'GOOGLE_CALENDAR_DATABASE_ERROR', 'Không thể đọc hoặc lưu dữ liệu Google Calendar. Hãy kiểm tra migration và thử lại.');
  return response.status === 204 ? null : readJson(response);
}
async function connection(env: GoogleCalendarEnvironment, token: string, userId: string, fetcher: GoogleCalendarFetcher, full = false): Promise<Connection | null> {
  const fields = full ? '*' : 'user_id,google_email,calendar_id,calendar_name,time_zone,granted_scopes,last_synced_at,last_error';
  const data = await supabase(env, token, `google_calendar_connections?user_id=eq.${encodeURIComponent(userId)}&select=${fields}&limit=1`, fetcher);
  if (!Array.isArray(data) || !data.length) return null;
  return object(data[0]) && data[0].user_id === userId ? data[0] as unknown as Connection : null;
}
function hasEditScope(scopes?: string | null): boolean { return Boolean(scopes?.split(/\s+/).some(scope => scope === GOOGLE_CALENDAR_EDIT_SCOPE || scope === 'https://www.googleapis.com/auth/calendar')); }
function publicConnection(value: Connection | null, configured: boolean): GoogleCalendarStatus { return { configured, connected: Boolean(value), ...(value ? { canEdit: hasEditScope(value.granted_scopes), googleEmail: value.google_email, calendarId: value.calendar_id, calendarName: value.calendar_name || undefined, timeZone: value.time_zone || undefined, lastSyncedAt: value.last_synced_at || null, lastError: value.last_error || null } : {}) }; }
async function patchConnection(env: GoogleCalendarEnvironment, token: string, userId: string, patch: Record<string, unknown>, fetcher: GoogleCalendarFetcher) { await supabase(env, token, `google_calendar_connections?user_id=eq.${encodeURIComponent(userId)}`, fetcher, 'PATCH', patch, 'return=minimal'); }
async function googleJson(fetcher: GoogleCalendarFetcher, url: string, init: RequestInit, message: string): Promise<Record<string, unknown>> { const response = await timed(fetcher, url, init); const data = await readJson(response); if (!response.ok || !object(data)) throw new GoogleCalendarError(response.status === 401 || response.status === 403 ? 401 : 502, 'GOOGLE_CALENDAR_PROVIDER_ERROR', message); return data; }
async function tokenRequest(settings: Config, fetcher: GoogleCalendarFetcher, body: Record<string, string>): Promise<Record<string, unknown>> { const response = await timed(fetcher, GOOGLE_TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ client_id: settings.clientId, client_secret: settings.clientSecret, ...body }).toString() }); const data = await readJson(response); if (!response.ok || !object(data)) throw new GoogleCalendarError(401, 'GOOGLE_CALENDAR_RECONNECT_REQUIRED', 'Google không cấp quyền truy cập. Hãy kết nối lại và chọn đúng tài khoản Google.'); return data; }
async function grantedScopes(fetcher: GoogleCalendarFetcher, access: string, supplied?: unknown): Promise<string | null> {
  if (text(supplied)) return text(supplied);
  try { const data = await googleJson(fetcher, `https://oauth2.googleapis.com/tokeninfo?${new URLSearchParams({ access_token: access })}`, { headers: { Accept: 'application/json' } }, 'Không thể xác minh quyền Google Calendar.'); return text(data.scope) || null; } catch { return null; }
}
async function accessToken(settings: Config, env: GoogleCalendarEnvironment, token: string, row: Connection, fetcher: GoogleCalendarFetcher): Promise<string> {
  const expires = Date.parse(row.expires_at || '');
  if (Number.isFinite(expires) && expires > Date.now() + 60_000) return decryptToken(row.access_token_cipher, settings.tokenKey);
  const refresh = decryptToken(row.refresh_token_cipher, settings.tokenKey);
  const data = await tokenRequest(settings, fetcher, { grant_type: 'refresh_token', refresh_token: refresh });
  const access = text(data.access_token); if (!access) throw new GoogleCalendarError(401, 'GOOGLE_CALENDAR_RECONNECT_REQUIRED', 'Google không cấp token mới. Hãy kết nối lại Google Calendar.');
  const expiresAt = new Date(Date.now() + (typeof data.expires_in === 'number' ? data.expires_in : 3600) * 1000).toISOString();
  const scopes = text(data.scope) || row.granted_scopes || null; if (scopes) row.granted_scopes = scopes;
  await patchConnection(env, token, row.user_id, { access_token_cipher: encrypt(access, settings.tokenKey), expires_at: expiresAt, ...(scopes ? { granted_scopes: scopes } : {}), ...(text(data.refresh_token) ? { refresh_token_cipher: encrypt(text(data.refresh_token), settings.tokenKey) } : {}), last_error: null, updated_at: new Date().toISOString() }, fetcher);
  return access;
}

function dateParts(value: string, zone: string): { date: string; time: string } | null {
  const date = new Date(value); if (Number.isNaN(date.getTime())) return null;
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
  if (!parts.year || !parts.month || !parts.day || !parts.hour || !parts.minute) return null;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
function safeZone(value?: string | null): string { if (!value) return DEFAULT_TIME_ZONE; try { new Intl.DateTimeFormat('en', { timeZone: value }).format(); return value; } catch { return DEFAULT_TIME_ZONE; } }
function shiftDate(value: string, amount: number): string { const date = new Date(`${value}T00:00:00Z`); if (Number.isNaN(date.getTime())) return value; date.setUTCDate(date.getUTCDate() + amount); return date.toISOString().slice(0, 10); }
function previousDate(value: string): string { return shiftDate(value, -1); }
function validDate(value: string): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value; }
function validTime(value: string): boolean { return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value); }
function plain(value: string): string { return value.replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/(?:p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim(); }
function safeLink(value: unknown): string | null { if (typeof value !== 'string') return null; try { const url = new URL(value); return url.protocol === 'https:' && (url.hostname === 'calendar.google.com' || url.hostname === 'www.google.com' && url.pathname.startsWith('/calendar/')) ? url.toString() : null; } catch { return null; } }
export function googleCalendarEventId(userId: string, calendarId: string, eventId: string): string { return `gcal_${createHash('sha256').update(`${userId}\0${calendarId}\0${eventId}`).digest('hex').slice(0, 40)}`; }
export function mapGoogleCalendarEvent(userId: string, calendarId: string, event: GoogleEvent, timeZone?: string | null): Record<string, unknown> | null {
  if (!event.id || event.status === 'cancelled' || !event.start) return null;
  const zone = safeZone(timeZone || DEFAULT_TIME_ZONE);
  let date = ''; let endDate = ''; let startTime: string | null = null; let endTime: string | null = null;
  if (event.start.date) {
    date = event.start.date; endDate = event.end?.date ? previousDate(event.end.date) : date; if (endDate < date) endDate = date;
  } else if (event.start.dateTime) {
    const start = dateParts(event.start.dateTime, zone); if (!start) return null; date = start.date; startTime = start.time;
    const end = event.end?.dateTime ? dateParts(event.end.dateTime, zone) : null;
    endDate = end?.date || date; endTime = end?.time || null;
  } else return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < date) return null;
  return { id: googleCalendarEventId(userId, calendarId, event.id), user_id: userId, title: text(event.summary) || '(Không có tiêu đề)', description: plain(text(event.description)), date, end_date: endDate, start_time: startTime, end_time: endTime, color: GOOGLE_CALENDAR_COLOR, recurring: null, google_calendar_id: calendarId, google_event_id: event.id, google_html_link: safeLink(event.htmlLink), google_read_only: true, google_etag: text(event.etag) || null };
}

async function deleteImported(env: GoogleCalendarEnvironment, token: string, userId: string, fetcher: GoogleCalendarFetcher, calendarId?: string, ids?: string[]) {
  const filters = [`user_id=eq.${encodeURIComponent(userId)}`, 'google_event_id=not.is.null', ...(calendarId ? [`google_calendar_id=eq.${encodeURIComponent(calendarId)}`] : [])];
  if (ids) { if (!ids.length) return; for (let offset = 0; offset < ids.length; offset += 100) await supabase(env, token, `events?${[...filters, `id=in.(${ids.slice(offset, offset + 100).map(encodeURIComponent).join(',')})`].join('&')}`, fetcher, 'DELETE', undefined, 'return=minimal'); }
  else await supabase(env, token, `events?${filters.join('&')}`, fetcher, 'DELETE', undefined, 'return=minimal');
}
async function existingImported(env: GoogleCalendarEnvironment, token: string, userId: string, calendarId: string, fetcher: GoogleCalendarFetcher): Promise<{ id: string; google_event_id: string }[]> {
  const rows: { id: string; google_event_id: string }[] = [];
  for (let offset = 0; offset < MAX_EVENTS; offset += 500) {
    const data = await supabase(env, token, `events?user_id=eq.${encodeURIComponent(userId)}&google_calendar_id=eq.${encodeURIComponent(calendarId)}&google_event_id=not.is.null&select=id,google_event_id&order=id.asc&limit=500&offset=${offset}`, fetcher);
    if (!Array.isArray(data)) throw new GoogleCalendarError(502, 'GOOGLE_CALENDAR_DATABASE_ERROR', 'Không thể kiểm tra các sự kiện đã đồng bộ.');
    for (const row of data) if (object(row) && typeof row.id === 'string' && typeof row.google_event_id === 'string') rows.push({ id: row.id, google_event_id: row.google_event_id });
    if (data.length < 500) return rows;
  }
  throw new GoogleCalendarError(502, 'GOOGLE_CALENDAR_TOO_MANY_EVENTS', 'Có quá nhiều sự kiện đã đồng bộ để kiểm tra an toàn. Hãy thu hẹp lịch Google và thử lại.');
}
async function fetchEvents(access: string, calendarId: string, fetcher: GoogleCalendarFetcher): Promise<GoogleEvent[]> {
  const now = Date.now(); const start = new Date(now - GOOGLE_CALENDAR_PAST_DAYS * 86_400_000).toISOString(); const end = new Date(now + GOOGLE_CALENDAR_FUTURE_DAYS * 86_400_000).toISOString();
  const events: GoogleEvent[] = []; let pageToken = '';
  for (let page = 0; page < Math.ceil(MAX_EVENTS / PAGE_SIZE); page++) {
    const url = new URL(`${GOOGLE_CALENDAR}/calendars/${encodeURIComponent(calendarId)}/events`); url.search = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', orderBy: 'startTime', timeMin: start, timeMax: end, maxResults: String(PAGE_SIZE), ...(pageToken ? { pageToken } : {}) }).toString();
    const data = await googleJson(fetcher, url.toString(), { headers: { Authorization: `Bearer ${access}`, Accept: 'application/json' } }, 'Không thể đọc lịch Google. Hãy thử lại hoặc kết nối lại tài khoản.');
    if (!Array.isArray(data.items)) throw new GoogleCalendarError(502, 'GOOGLE_CALENDAR_PROVIDER_ERROR', 'Google Calendar trả dữ liệu không hợp lệ. Vui lòng thử lại.');
    events.push(...data.items.filter(object) as unknown as GoogleEvent[]);
    if (events.length > MAX_EVENTS) throw new GoogleCalendarError(502, 'GOOGLE_CALENDAR_TOO_MANY_EVENTS', 'Lịch có quá nhiều sự kiện trong khoảng đồng bộ. Hãy thu hẹp lịch Google và thử lại.');
    pageToken = text(data.nextPageToken); if (!pageToken) return events;
  }
  throw new GoogleCalendarError(502, 'GOOGLE_CALENDAR_TOO_MANY_EVENTS', 'Lịch có quá nhiều sự kiện trong khoảng đồng bộ. Hãy thu hẹp lịch Google và thử lại.');
}

function eventPatch(value: unknown): GoogleCalendarEventPatch {
  if (!object(value)) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Yêu cầu sửa sự kiện không hợp lệ.');
  const eventId = text(value.eventId); if (!eventId || eventId.length > 1024) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Thiếu mã sự kiện Google hợp lệ.');
  const patch: GoogleCalendarEventPatch = { eventId };
  for (const field of ['title', 'description', 'startDate', 'endDate', 'startTime', 'endTime', 'etag'] as const) {
    if (value[field] === undefined || field === 'etag' && value[field] === null) { if (field === 'etag' && value[field] === null) patch.etag = null; continue; }
    if (typeof value[field] !== 'string') throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Trường sửa sự kiện không hợp lệ.');
    const item = value[field] as string; if (field !== 'description' && field !== 'etag' && field !== 'title' && item.length > 32 || field === 'etag' && item.length > 1024) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Trường sửa sự kiện quá dài.');
    if (field === 'title' && (!item.trim() || item.trim().length > 1024)) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Tiêu đề phải có từ 1 đến 1.024 ký tự.');
    if (field === 'description' && item.length > 8192) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Ghi chú không được quá 8.192 ký tự.');
    patch[field] = field === 'title' ? item.trim() : item;
  }
  if (value.allDay !== undefined) { if (typeof value.allDay !== 'boolean') throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Giá trị cả ngày không hợp lệ.'); patch.allDay = value.allDay; }
  if (patch.startDate !== undefined && !validDate(patch.startDate) || patch.endDate !== undefined && !validDate(patch.endDate)) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Ngày sự kiện không hợp lệ.');
  if (patch.startTime !== undefined && patch.startTime !== '' && !validTime(patch.startTime) || patch.endTime !== undefined && patch.endTime !== '' && !validTime(patch.endTime)) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Giờ sự kiện không hợp lệ.');
  if (patch.title === undefined && patch.description === undefined && patch.startDate === undefined && patch.endDate === undefined && patch.startTime === undefined && patch.endTime === undefined && patch.allDay === undefined) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Chọn ít nhất một trường cần sửa.');
  return patch;
}

function providerPatch(patch: GoogleCalendarEventPatch, event: GoogleEvent, userId: string, calendarId: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (patch.title !== undefined) result.summary = patch.title;
  if (patch.description !== undefined) result.description = patch.description;
  if (patch.startDate === undefined && patch.endDate === undefined && patch.startTime === undefined && patch.endTime === undefined && patch.allDay === undefined) return result;
  const mapped = mapGoogleCalendarEvent(userId, calendarId, event); if (!mapped) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_EVENT_UNAVAILABLE', 'Không thể đọc thời gian sự kiện Google hiện tại.');
  const originalStart = String(mapped.date); const originalEnd = String(mapped.end_date); const originalAllDay = mapped.start_time === null;
  const allDay = patch.allDay ?? (patch.startTime === '' && patch.endTime === '' ? true : patch.startTime !== undefined || patch.endTime !== undefined ? false : originalAllDay);
  if (!allDay && (patch.startTime === '' || patch.endTime === '')) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Sự kiện có giờ cần giờ bắt đầu và giờ kết thúc hợp lệ.');
  const startDate = patch.startDate ?? originalStart; const endDate = patch.endDate ?? (patch.startDate && originalStart === originalEnd ? patch.startDate : originalEnd);
  if (endDate < startDate) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Ngày kết thúc không được trước ngày bắt đầu.');
  if (allDay) {
    if (endDate === '9999-12-31') throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Ngày kết thúc sự kiện quá xa.');
    result.start = { date: startDate }; result.end = { date: shiftDate(endDate, 1) }; return result;
  }
  const startTime = patch.startTime || (typeof mapped.start_time === 'string' ? mapped.start_time : '09:00');
  const endTime = patch.endTime || (typeof mapped.end_time === 'string' ? mapped.end_time : '10:00');
  if (`${endDate}T${endTime}` <= `${startDate}T${startTime}`) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Thời gian kết thúc phải sau thời gian bắt đầu.');
  result.start = { dateTime: `${startDate}T${startTime}:00+07:00`, timeZone: DEFAULT_TIME_ZONE }; result.end = { dateTime: `${endDate}T${endTime}:00+07:00`, timeZone: DEFAULT_TIME_ZONE }; return result;
}

const etagKey = (value: string): string => value.replace(/^W\//, '').replace(/^"(.*)"$/, '$1');
const ifMatch = (value: string): string => value.startsWith('"') || value.startsWith('W/"') ? value : `"${value.replace(/"/g, '')}"`;
function scopeDenied(data: unknown): boolean { if (!object(data) || !object(data.error)) return false; const error = data.error; const details = Array.isArray(error.errors) ? error.errors : []; return String(error.status || '').toLowerCase() === 'permission_denied' && /scope/i.test(String(error.message || '')) || /insufficient authentication scopes|access_token_scope_insufficient|insufficient permission/i.test(String(error.message || '')) || details.some(detail => object(detail) && ['insufficientPermissions', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'].includes(String(detail.reason))); }
async function googleEventRequest(fetcher: GoogleCalendarFetcher, access: string, calendarId: string, eventId: string, method = 'GET', patch?: Record<string, unknown>, etag?: string): Promise<GoogleEvent> {
  const url = new URL(`${GOOGLE_CALENDAR}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`); if (method === 'PATCH') url.searchParams.set('sendUpdates', 'none');
  const response = await timed(fetcher, url.toString(), { method, headers: { Authorization: `Bearer ${access}`, Accept: 'application/json', ...(method === 'PATCH' ? { 'Content-Type': 'application/json' } : {}), ...(etag ? { 'If-Match': ifMatch(etag) } : {}) }, ...(patch ? { body: JSON.stringify(patch) } : {}) });
  const data = await readJson(response);
  if (response.ok && object(data)) return data as unknown as GoogleEvent;
  if (response.status === 401) throw new GoogleCalendarError(401, 'GOOGLE_CALENDAR_RECONNECT_REQUIRED', 'Phiên Google đã hết hạn. Hãy kết nối lại Google Calendar.');
  if (response.status === 403 && scopeDenied(data)) throw new GoogleCalendarError(403, 'GOOGLE_CALENDAR_EDIT_PERMISSION', 'Google chưa cấp quyền sửa sự kiện. Hãy bấm “Cấp quyền sửa” và cho phép quyền sửa lịch.');
  if (response.status === 403) throw new GoogleCalendarError(403, 'GOOGLE_CALENDAR_EVENT_FORBIDDEN', 'Google không cho phép sửa sự kiện này. Hãy kiểm tra quyền hoặc mở trực tiếp trong Google Calendar.');
  if (response.status === 404 || response.status === 410) throw new GoogleCalendarError(404, 'GOOGLE_CALENDAR_EVENT_UNAVAILABLE', 'Sự kiện không còn trên Google hoặc đã bị xóa. Hãy đồng bộ lại lịch.');
  if (response.status === 409 || response.status === 412) throw new GoogleCalendarError(409, 'GOOGLE_CALENDAR_EVENT_CONFLICT', 'Sự kiện đã thay đổi trên Google. Hãy đóng biểu mẫu, đồng bộ lại và mở sự kiện để sửa bản mới nhất.');
  if (response.status === 429) throw new GoogleCalendarError(429, 'GOOGLE_CALENDAR_RATE_LIMIT', 'Google đang giới hạn yêu cầu. Vui lòng thử lại sau.');
  if (response.status === 400) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_EVENT_INVALID', 'Google không chấp nhận thay đổi này. Hãy kiểm tra thông tin sự kiện và thử lại.');
  throw new GoogleCalendarError(502, 'GOOGLE_CALENDAR_PROVIDER_ERROR', 'Không thể cập nhật sự kiện Google. Vui lòng thử lại.');
}

async function importedEvent(env: GoogleCalendarEnvironment, token: string, userId: string, calendarId: string, eventId: string, fetcher: GoogleCalendarFetcher): Promise<Record<string, unknown> | null> {
  const base = `events?user_id=eq.${encodeURIComponent(userId)}&google_calendar_id=eq.${encodeURIComponent(calendarId)}&select=id,google_event_id,google_etag&limit=1`;
  for (const filter of [`google_event_id=eq.${encodeURIComponent(eventId)}`, `id=eq.${encodeURIComponent(eventId)}`]) {
    const data = await supabase(env, token, `${base}&${filter}`, fetcher);
    if (!Array.isArray(data)) throw new GoogleCalendarError(502, 'GOOGLE_CALENDAR_DATABASE_ERROR', 'Không thể kiểm tra sự kiện đã đồng bộ.');
    if (data.length && object(data[0]) && typeof data[0].google_event_id === 'string' && typeof data[0].id === 'string') return data[0];
  }
  return null;
}
async function persistEvent(env: GoogleCalendarEnvironment, token: string, userId: string, calendarId: string, event: GoogleEvent, fetcher: GoogleCalendarFetcher) {
  const mapped = mapGoogleCalendarEvent(userId, calendarId, event); if (!mapped) return false;
  const fields = Object.fromEntries(Object.entries(mapped).filter(([key]) => !['id', 'user_id', 'google_calendar_id', 'google_event_id', 'google_read_only'].includes(key)));
  await supabase(env, token, `events?user_id=eq.${encodeURIComponent(userId)}&google_calendar_id=eq.${encodeURIComponent(calendarId)}&google_event_id=eq.${encodeURIComponent(String(mapped.google_event_id))}`, fetcher, 'PATCH', fields, 'return=minimal'); return true;
}

async function updateEvent(settings: Config, env: GoogleCalendarEnvironment, token: string, userId: string, value: unknown, fetcher: GoogleCalendarFetcher): Promise<GoogleCalendarUpdateResult> {
  const patch = eventPatch(value); const row = await connection(env, token, userId, fetcher, true);
  if (!row) throw new GoogleCalendarError(404, 'GOOGLE_CALENDAR_NOT_CONNECTED', 'Tài khoản Life OS này chưa kết nối Google Calendar.');
  if (!hasEditScope(row.granted_scopes)) throw new GoogleCalendarError(403, 'GOOGLE_CALENDAR_EDIT_PERMISSION', 'Kết nối hiện tại chỉ có quyền đọc. Hãy bấm “Cấp quyền sửa” để cấp quyền sửa sự kiện Google.');
  const local = await importedEvent(env, token, userId, row.calendar_id, patch.eventId, fetcher);
  if (!local) throw new GoogleCalendarError(404, 'GOOGLE_CALENDAR_EVENT_UNAVAILABLE', 'Không tìm thấy sự kiện trong lịch Google đã kết nối của tài khoản này. Hãy đồng bộ lại.');
  const eventId = String(local.google_event_id); const access = await accessToken(settings, env, token, row, fetcher); let current: GoogleEvent;
  try { current = await googleEventRequest(fetcher, access, row.calendar_id, eventId); }
  catch (error) { if (error instanceof GoogleCalendarError && error.code === 'GOOGLE_CALENDAR_EDIT_PERMISSION') { try { await patchConnection(env, token, userId, { granted_scopes: (row.granted_scopes || '').split(/\s+/).filter(scope => scope && scope !== GOOGLE_CALENDAR_EDIT_SCOPE && scope !== 'https://www.googleapis.com/auth/calendar').join(' ') || null, updated_at: new Date().toISOString() }, fetcher); } catch { /* Keep the permission response. */ } } throw error; }
  current.id ||= eventId;
  if (current.status === 'cancelled') throw new GoogleCalendarError(404, 'GOOGLE_CALENDAR_EVENT_UNAVAILABLE', 'Sự kiện không còn trên Google hoặc đã bị xóa. Hãy đồng bộ lại lịch.');
  if (current.locked) throw new GoogleCalendarError(403, 'GOOGLE_CALENDAR_EVENT_FORBIDDEN', 'Sự kiện Google này bị khóa và không thể sửa từ Life OS. Hãy mở trong Google Calendar.');
  const remoteEtag = text(current.etag); const knownEtag = text(local.google_etag); const expected = patch.etag !== undefined && patch.etag !== null ? text(patch.etag) : knownEtag;
  if (remoteEtag && expected && etagKey(remoteEtag) !== etagKey(expected)) {
    try { await persistEvent(env, token, userId, row.calendar_id, { ...current, id: current.id || eventId }, fetcher); } catch { /* Keep the conflict response. */ }
    throw new GoogleCalendarError(409, 'GOOGLE_CALENDAR_EVENT_CONFLICT', 'Sự kiện đã thay đổi trên Google. Hãy đóng biểu mẫu, đồng bộ lại và mở sự kiện để sửa bản mới nhất.');
  }
  const body = providerPatch(patch, current, userId, row.calendar_id);
  try {
    const result = await googleEventRequest(fetcher, access, row.calendar_id, eventId, 'PATCH', body, remoteEtag || undefined);
    const updated = { ...current, ...result, id: current.id || eventId };
    try { if (!await persistEvent(env, token, userId, row.calendar_id, updated, fetcher)) throw new Error('Invalid event'); }
    catch { throw new GoogleCalendarError(502, 'GOOGLE_CALENDAR_LOCAL_UPDATE_FAILED', 'Google đã lưu thay đổi nhưng Life OS chưa cập nhật bản sao. Hãy đồng bộ lại lịch.'); }
    return { ...publicConnection(row, true), updated: true };
  } catch (error) {
    if (error instanceof GoogleCalendarError && error.code === 'GOOGLE_CALENDAR_EDIT_PERMISSION') { try { await patchConnection(env, token, userId, { granted_scopes: (row.granted_scopes || '').split(/\s+/).filter(scope => scope && scope !== GOOGLE_CALENDAR_EDIT_SCOPE && scope !== 'https://www.googleapis.com/auth/calendar').join(' ') || null, updated_at: new Date().toISOString() }, fetcher); } catch { /* Keep the permission response. */ } }
    if (error instanceof GoogleCalendarError && error.code === 'GOOGLE_CALENDAR_EVENT_CONFLICT') { try { const latest = await googleEventRequest(fetcher, access, row.calendar_id, eventId); await persistEvent(env, token, userId, row.calendar_id, { ...latest, id: latest.id || eventId }, fetcher); } catch { /* Keep the conflict response. */ } }
    throw error;
  }
}

async function sync(settings: Config, env: GoogleCalendarEnvironment, token: string, userId: string, fetcher: GoogleCalendarFetcher): Promise<GoogleCalendarSyncResult> {
  const row = await connection(env, token, userId, fetcher, true); if (!row) throw new GoogleCalendarError(404, 'GOOGLE_CALENDAR_NOT_CONNECTED', 'Tài khoản Life OS này chưa kết nối Google Calendar.');
  try {
    const access = await accessToken(settings, env, token, row, fetcher);
    const events = await fetchEvents(access, row.calendar_id, fetcher);
    const mapped = events.flatMap(event => { const value = mapGoogleCalendarEvent(userId, row.calendar_id, event); return value ? [value] : []; });
    for (let offset = 0; offset < mapped.length; offset += 100) await supabase(env, token, 'events?on_conflict=id', fetcher, 'POST', mapped.slice(offset, offset + 100), 'resolution=merge-duplicates,return=minimal');
    const existing = await existingImported(env, token, userId, row.calendar_id, fetcher);
    const current = new Set(mapped.map(event => String(event.google_event_id))); const stale = existing.filter(event => !current.has(event.google_event_id)).map(event => event.id);
    await deleteImported(env, token, userId, fetcher, row.calendar_id, stale);
    await supabase(env, token, `events?user_id=eq.${encodeURIComponent(userId)}&google_event_id=not.is.null&google_calendar_id=neq.${encodeURIComponent(row.calendar_id)}`, fetcher, 'DELETE', undefined, 'return=minimal');
    const lastSyncedAt = new Date().toISOString(); await patchConnection(env, token, userId, { last_synced_at: lastSyncedAt, last_error: null, updated_at: lastSyncedAt }, fetcher);
    return { ...publicConnection({ ...row, last_synced_at: lastSyncedAt, last_error: null }, true), synced: mapped.length, removed: stale.length };
  } catch (error) { const message = error instanceof GoogleCalendarError ? error.message : 'Không thể đồng bộ Google Calendar. Vui lòng thử lại.'; try { await patchConnection(env, token, userId, { last_error: message, updated_at: new Date().toISOString() }, fetcher); } catch { /* Keep the original error. */ } throw error; }
}

function redirect(url: URL, cookie?: string): GoogleCalendarResult { return { status: 302, headers: { Location: url.toString(), 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) } }; }

export async function processGoogleCalendarRequest(request: GoogleCalendarRequest, env: GoogleCalendarEnvironment = process.env, fetcher: GoogleCalendarFetcher = fetch): Promise<GoogleCalendarResult> {
  const settings = config(env); const db = databaseConfig(env);
  try {
    if (request.callback) {
      if (!settings) return json(503, { error: 'Google Calendar chưa được cấu hình trên máy chủ.', code: 'GOOGLE_CALENDAR_NOT_CONFIGURED' });
      const target = new URL('/calendar', settings.redirectUri); const query = request.query || {};
      const cookie = oauthCookie(request, settings.tokenKey);
      if (query.error) { target.searchParams.set('google_error', query.error === 'access_denied' ? 'denied' : 'failed'); return redirect(target, cookieHeader('', settings.redirectUri, true)); }
      if (!cookie || !query.state || !equal(cookie.state, query.state) || !query.code) { target.searchParams.set('google_error', 'invalid'); return redirect(target, cookieHeader('', settings.redirectUri, true)); }
      cookie.code = query.code; target.searchParams.set('google_callback', '1'); return redirect(target, cookieHeader(encrypt(JSON.stringify(cookie), settings.tokenKey), settings.redirectUri));
    }
    if (request.method === 'GET') {
      const auth = await authenticate(request, env, fetcher); if (!db) return json(503, { error: 'Máy chủ chưa cấu hình Supabase.', code: 'GOOGLE_CALENDAR_NOT_CONFIGURED' });
      let row: Connection | null = null;
      try { row = await connection(env, auth.token, auth.userId, fetcher); }
      catch (error) { if (settings || !(error instanceof GoogleCalendarError) || error.code !== 'GOOGLE_CALENDAR_DATABASE_ERROR') throw error; }
      return json(200, publicConnection(row, Boolean(settings)) as unknown as Record<string, unknown>);
    }
    if (request.method !== 'POST') return json(405, { error: 'Phương thức không được hỗ trợ.', code: 'METHOD_NOT_ALLOWED' });
    const auth = await authenticate(request, env, fetcher); const action = object(request.body) ? request.body.action : undefined;
    if (action === 'disconnect') {
      const row = await connection(env, auth.token, auth.userId, fetcher, true); if (!row) return json(200, { configured: Boolean(settings), connected: false });
      await deleteImported(env, auth.token, auth.userId, fetcher);
      await supabase(env, auth.token, `google_calendar_connections?user_id=eq.${encodeURIComponent(auth.userId)}`, fetcher, 'DELETE', undefined, 'return=minimal');
      if (settings) { try { const refresh = decryptToken(row.refresh_token_cipher, settings.tokenKey); await timed(fetcher, 'https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: refresh }).toString() }, 8_000); } catch { /* Local disconnect still succeeds. */ } }
      return json(200, { configured: Boolean(settings), connected: false });
    }
    if (!settings) return json(503, { error: 'Quản trị viên chưa cấu hình Google OAuth cho Life OS.', code: 'GOOGLE_CALENDAR_NOT_CONFIGURED' });
    if (action === 'connect') {
      const state = randomBytes(24).toString('base64url'); const verifier = randomBytes(48).toString('base64url'); const challenge = createHash('sha256').update(verifier).digest('base64url');
      const cookie = encrypt(JSON.stringify({ userId: auth.userId, state, verifier, createdAt: Date.now() }), settings.tokenKey);
      const url = new URL(GOOGLE_AUTH); url.search = new URLSearchParams({ client_id: settings.clientId, redirect_uri: settings.redirectUri, response_type: 'code', scope: GOOGLE_CALENDAR_SCOPES.join(' '), access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false', state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
      return json(200, { url: url.toString() }, { 'Set-Cookie': cookieHeader(cookie, settings.redirectUri) });
    }
    if (action === 'complete') {
      const cookie = oauthCookie(request, settings.tokenKey); if (!cookie?.code || cookie.userId !== auth.userId) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_STATE_INVALID', 'Phiên kết nối Google không hợp lệ hoặc đã hết hạn. Hãy kết nối lại từ tài khoản Life OS hiện tại.');
      const tokens = await tokenRequest(settings, fetcher, { grant_type: 'authorization_code', code: cookie.code, redirect_uri: settings.redirectUri, code_verifier: cookie.verifier });
      const access = text(tokens.access_token); if (!access) throw new GoogleCalendarError(502, 'GOOGLE_CALENDAR_PROVIDER_ERROR', 'Google không trả token truy cập hợp lệ. Hãy thử lại.');
      const profile = await googleJson(fetcher, GOOGLE_USER, { headers: { Authorization: `Bearer ${access}`, Accept: 'application/json' } }, 'Không thể xác nhận tài khoản Google. Hãy thử lại.');
      const calendar = await googleJson(fetcher, `${GOOGLE_CALENDAR}/users/me/calendarList/primary`, { headers: { Authorization: `Bearer ${access}`, Accept: 'application/json' } }, 'Không thể đọc lịch chính của tài khoản Google. Hãy kiểm tra quyền Calendar.');
      const calendarId = text(calendar.id) || 'primary'; const googleEmail = text(profile.email) || calendarId; const previous = await connection(env, auth.token, auth.userId, fetcher, true);
      const refresh = text(tokens.refresh_token) || (previous?.google_email === googleEmail && previous?.calendar_id === calendarId ? previous.refresh_token_cipher : '');
      if (!refresh) throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_RECONNECT_REQUIRED', 'Google chưa cấp quyền làm mới. Hãy thu hồi quyền cũ trong Google và kết nối lại.');
      const expiresAt = new Date(Date.now() + (typeof tokens.expires_in === 'number' ? tokens.expires_in : 3600) * 1000).toISOString();
      const scopes = await grantedScopes(fetcher, access, tokens.scope);
      const row = { user_id: auth.userId, google_email: googleEmail, calendar_id: calendarId, calendar_name: text(calendar.summary) || googleEmail, time_zone: text(calendar.timeZone) || DEFAULT_TIME_ZONE, granted_scopes: scopes, access_token_cipher: encrypt(access, settings.tokenKey), refresh_token_cipher: text(tokens.refresh_token) ? encrypt(refresh, settings.tokenKey) : refresh, expires_at: expiresAt, last_error: null, updated_at: new Date().toISOString() };
      await supabase(env, auth.token, 'google_calendar_connections?on_conflict=user_id', fetcher, 'POST', row, 'resolution=merge-duplicates,return=minimal');
      if (previous?.calendar_id && previous.calendar_id !== calendarId) await deleteImported(env, auth.token, auth.userId, fetcher, previous.calendar_id);
      return json(200, publicConnection(row as unknown as Connection, true) as unknown as Record<string, unknown>, { 'Set-Cookie': cookieHeader('', settings.redirectUri, true) });
    }
    if (action === 'sync') return json(200, await sync(settings, env, auth.token, auth.userId, fetcher) as unknown as Record<string, unknown>);
    if (action === 'update_event') return json(200, await updateEvent(settings, env, auth.token, auth.userId, request.body, fetcher) as unknown as Record<string, unknown>);
    return json(400, { error: 'Yêu cầu Google Calendar không hợp lệ.', code: 'GOOGLE_CALENDAR_BAD_REQUEST' });
  } catch (error) {
    if (error instanceof GoogleCalendarError) return json(error.status, { error: error.message, code: error.code });
    return json(502, { error: 'Không thể kết nối Google Calendar. Vui lòng thử lại.', code: 'GOOGLE_CALENDAR_NETWORK_ERROR' });
  }
}

async function body(req: IncomingMessage): Promise<unknown> { let size = 0; const chunks: Buffer[] = []; for await (const chunk of req) { const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); size += value.length; if (size > 16_384) throw new GoogleCalendarError(413, 'GOOGLE_CALENDAR_BODY_TOO_LARGE', 'Yêu cầu quá lớn.'); chunks.push(value); } if (!size) return {}; try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Yêu cầu không hợp lệ.'); } }
export async function handleGoogleCalendarRequest(req: IncomingMessage, res: ServerResponse, env: GoogleCalendarEnvironment = process.env, callback = false) {
  const url = new URL(req.url || '/', 'http://localhost'); const query = Object.fromEntries(url.searchParams.entries());
  try {
    const result = await processGoogleCalendarRequest({ method: req.method, headers: req.headers as Record<string, string | string[] | undefined>, query, callback, ...(req.method === 'POST' ? { body: await body(req) } : {}) }, env);
    res.statusCode = result.status; for (const [name, value] of Object.entries(result.headers || {})) res.setHeader(name, value); if (result.body) { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(result.body)); } else res.end();
  } catch (error) { const failure = error instanceof GoogleCalendarError ? error : new GoogleCalendarError(400, 'GOOGLE_CALENDAR_BAD_REQUEST', 'Yêu cầu không hợp lệ.'); res.statusCode = failure.status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify({ error: failure.message, code: failure.code })); }
}
