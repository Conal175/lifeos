// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { googleCalendarEventId, mapGoogleCalendarEvent, processGoogleCalendarRequest, type GoogleCalendarFetcher } from '../server/google-calendar';

const userA = '00000000-0000-4000-8000-000000000001';
const userB = '00000000-0000-4000-8000-000000000002';
const env = { SUPABASE_URL: 'https://supabase.test', SUPABASE_ANON_KEY: 'anon', GOOGLE_CALENDAR_CLIENT_ID: 'client', GOOGLE_CALENDAR_CLIENT_SECRET: 'secret', GOOGLE_CALENDAR_REDIRECT_URI: 'https://lifeos.test/api/google-calendar/callback', GOOGLE_CALENDAR_ENCRYPTION_KEY: 'a-long-random-encryption-key-for-tests-only' };
const auth = (user = userA) => ({ authorization: `Bearer token-${user}` });
const response = (data: unknown, status = 200) => new Response(data === null ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

function fake() {
  const connections = new Map<string, Record<string, any>>(); const events = new Map<string, Record<string, any>>(); const calls: { url: string; method: string; body?: any; headers?: Record<string, string> }[] = []; const options = { returnRefresh: true, includeTokenScope: true, scopes: 'openid email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events', patchStatus: 200, patchError: {} as Record<string, unknown>, failLocalUpdate: false, version: 1 };
  const googleEvents = new Map<string, any[]>([[userA, [{ id: 'a', etag: '"v1"', summary: 'Họp A', description: '<p>Ghi chú gốc</p>', start: { dateTime: '2026-12-21T02:00:00Z' }, end: { dateTime: '2026-12-21T03:00:00Z' }, htmlLink: 'https://www.google.com/calendar/event?eid=a', attendees: [{ email: 'guest@example.test' }] }]], [userB, [{ id: 'b', etag: '"v1"', summary: 'Họp B', start: { date: '2026-12-22' }, end: { date: '2026-12-23' } }]]]);
  const fetcher: GoogleCalendarFetcher = vi.fn(async (input, init) => {
    const url = new URL(String(input)); const method = init?.method || 'GET'; const headers = Object.fromEntries(new Headers(init?.headers).entries()); const body = init?.body ? typeof init.body === 'string' && headers['content-type']?.includes('application/json') ? JSON.parse(init.body) : init.body : undefined; calls.push({ url: url.toString(), method, body, headers });
    if (url.pathname === '/auth/v1/user') { const id = headers.authorization?.replace('Bearer token-', ''); return id === userA || id === userB ? response({ id }) : response({}, 401); }
    if (url.pathname === '/rest/v1/google_calendar_connections') {
      const owner = decodeURIComponent(url.searchParams.get('user_id')?.replace(/^eq\./, '') || '');
      if (method === 'GET') { const row = connections.get(owner); return response(row ? [row] : []); }
      if (method === 'POST') { connections.set(body.user_id, { ...connections.get(body.user_id), ...body }); return response(null, 204); }
      if (method === 'PATCH') { const row = connections.get(owner); if (row) connections.set(owner, { ...row, ...body }); return response(null, 204); }
      if (method === 'DELETE') { connections.delete(owner); return response(null, 204); }
    }
    if (url.pathname === '/rest/v1/events') {
      const owner = decodeURIComponent(url.searchParams.get('user_id')?.replace(/^eq\./, '') || '');
      const calendar = url.searchParams.get('google_calendar_id'); const eventId = url.searchParams.get('google_event_id'); const id = url.searchParams.get('id');
      const matches = (row: Record<string, any>) => row.user_id === owner && (!calendar || calendar.startsWith('eq.') && row.google_calendar_id === decodeURIComponent(calendar.slice(3))) && (!eventId || eventId === 'not.is.null' && Boolean(row.google_event_id) || eventId.startsWith('eq.') && row.google_event_id === decodeURIComponent(eventId.slice(3))) && (!id || id.startsWith('eq.') && row.id === decodeURIComponent(id.slice(3)));
      if (method === 'GET') return response([...events.values()].filter(matches));
      if (method === 'POST') { for (const row of body) events.set(row.id, { ...events.get(row.id), ...row }); return response(null, 204); }
      if (method === 'PATCH') { if (options.failLocalUpdate) return response({}, 500); for (const [key, row] of events) if (matches(row)) events.set(key, { ...row, ...body }); return response(null, 204); }
      if (method === 'DELETE') {
        const calendar = url.searchParams.get('google_calendar_id'); const ids = url.searchParams.get('id');
        for (const [id, row] of events) if (row.user_id === owner && row.google_event_id && (!calendar || calendar.startsWith('eq.') && row.google_calendar_id === decodeURIComponent(calendar.slice(3)) || calendar.startsWith('neq.') && row.google_calendar_id !== decodeURIComponent(calendar.slice(4))) && (!ids || ids.slice(4, -1).split(',').includes(id))) events.delete(id);
        return response(null, 204);
      }
    }
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/token') { const code = new URLSearchParams(String(body)).get('code') || ''; const suffix = code === `code-${userB}` ? 'B' : 'A'; return response({ access_token: `access-${suffix}`, ...(options.returnRefresh ? { refresh_token: `refresh-${suffix}` } : {}), ...(options.includeTokenScope ? { scope: options.scopes } : {}), expires_in: 3600 }); }
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/tokeninfo') return response({ scope: options.scopes });
    if (url.hostname === 'www.googleapis.com' && url.pathname === '/oauth2/v2/userinfo') return response({ email: headers.authorization === 'Bearer access-B' ? 'b@example.test' : 'a@example.test' });
    if (url.pathname === '/calendar/v3/users/me/calendarList/primary') return response(headers.authorization === 'Bearer access-B' ? { id: 'b@example.test', summary: 'Lịch B', timeZone: 'Asia/Ho_Chi_Minh' } : { id: 'a@example.test', summary: 'Lịch A', timeZone: 'Asia/Ho_Chi_Minh' });
    if (url.pathname.startsWith('/calendar/v3/calendars/') && url.pathname.endsWith('/events')) { const owner = headers.authorization === 'Bearer access-B' ? userB : userA; return response({ items: googleEvents.get(owner) || [] }); }
    if (url.pathname.startsWith('/calendar/v3/calendars/') && url.pathname.includes('/events/')) {
      const owner = headers.authorization === 'Bearer access-B' ? userB : userA; const eventId = decodeURIComponent(url.pathname.split('/').pop() || ''); const event = googleEvents.get(owner)?.find(item => item.id === eventId);
      if (!event) return response({}, 404);
      if (method === 'GET') return response(event);
      if (method === 'PATCH') {
        if (options.patchStatus !== 200) return response(options.patchError, options.patchStatus);
        if (headers['if-match'] && headers['if-match'] !== event.etag) return response({}, 412);
        options.version++; Object.assign(event, body, { etag: `"v${options.version}"` }); return response(event);
      }
    }
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/revoke') return response({});
    return response({}, 404);
  });
  return { fetcher, connections, events, calls, googleEvents, options };
}
function cookie(result: { headers?: Record<string, string> }) { return result.headers?.['Set-Cookie']?.split(';')[0] || ''; }

async function connected(fakeData: ReturnType<typeof fake>, user = userA) {
  const connect = await processGoogleCalendarRequest({ method: 'POST', headers: auth(user), body: { action: 'connect' } }, env, fakeData.fetcher);
  const state = new URL(String(connect.body?.url)).searchParams.get('state')!;
  const callback = await processGoogleCalendarRequest({ method: 'GET', callback: true, headers: { cookie: cookie(connect) }, query: { state, code: `code-${user}` } }, env, fakeData.fetcher);
  return processGoogleCalendarRequest({ method: 'POST', headers: { ...auth(user), cookie: cookie(callback) }, body: { action: 'complete' } }, env, fakeData.fetcher);
}

describe('Google Calendar per-account integration', () => {
  it('requires a Life OS session and reports missing server configuration', async () => {
    const data = fake();
    expect((await processGoogleCalendarRequest({ method: 'GET' }, env, data.fetcher)).status).toBe(401);
    expect((await processGoogleCalendarRequest({ method: 'GET', headers: auth() }, {}, data.fetcher)).status).toBe(503);
  });

  it('shows an unconfigured status without requiring the Google migration when OAuth is absent', async () => {
    const data = fake(); const fetcher: GoogleCalendarFetcher = (input, init) => String(input).includes('/rest/v1/google_calendar_connections') ? Promise.resolve(response({}, 404)) : data.fetcher(input, init);
    const result = await processGoogleCalendarRequest({ method: 'GET', headers: auth() }, { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY }, fetcher);
    expect(result.status).toBe(200); expect(result.body).toEqual({ configured: false, connected: false });
  });

  it('starts PKCE OAuth with account selection and a short-lived HttpOnly cookie', async () => {
    const data = fake(); const result = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'connect' } }, env, data.fetcher);
    expect(result.status).toBe(200); const url = new URL(String(result.body?.url));
    expect(url.hostname).toBe('accounts.google.com'); expect(url.searchParams.get('scope')?.split(' ')).toEqual(['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/calendar.events']); expect(url.searchParams.get('include_granted_scopes')).toBe('false'); expect(url.searchParams.get('prompt')).toContain('select_account'); expect(url.searchParams.get('code_challenge_method')).toBe('S256'); expect(url.searchParams.get('state')).toBeTruthy();
    expect(result.headers?.['Set-Cookie']).toContain('HttpOnly'); expect(result.headers?.['Set-Cookie']).toContain('SameSite=Lax'); expect(result.headers?.['Set-Cookie']).toContain('Secure');
  });

  it('rejects invalid OAuth state and binds completion to the initiating Life OS account', async () => {
    const data = fake(); const connect = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'connect' } }, env, data.fetcher); const state = new URL(String(connect.body?.url)).searchParams.get('state')!;
    const invalid = await processGoogleCalendarRequest({ method: 'GET', callback: true, headers: { cookie: cookie(connect) }, query: { state: 'wrong', code: 'code' } }, env, data.fetcher); expect(invalid.headers?.Location).toContain('google_error=invalid');
    const callback = await processGoogleCalendarRequest({ method: 'GET', callback: true, headers: { cookie: cookie(connect) }, query: { state, code: 'code-A' } }, env, data.fetcher);
    const other = await processGoogleCalendarRequest({ method: 'POST', headers: { ...auth(userB), cookie: cookie(callback) }, body: { action: 'complete' } }, env, data.fetcher); expect(other.status).toBe(400); expect(data.connections.size).toBe(0);
  });

  it('stores encrypted tokens per user and never returns them', async () => {
    const data = fake(); const result = await connected(data); expect(result.status).toBe(200); expect(result.body?.connected).toBe(true); expect(result.body?.canEdit).toBe(true); expect(result.body?.googleEmail).toBe('a@example.test'); expect(JSON.stringify(result.body)).not.toContain('access-A'); expect(JSON.stringify(result.body)).not.toContain('refresh-A');
    const row = data.connections.get(userA)!; expect(row.user_id).toBe(userA); expect(row.access_token_cipher).not.toContain('access-A'); expect(row.refresh_token_cipher).not.toContain('refresh-A'); expect(data.connections.has(userB)).toBe(false);
  });

  it('syncs only the authenticated account, is idempotent and preserves local events', async () => {
    const data = fake(); await connected(data); data.events.set('local', { id: 'local', user_id: userA, title: 'Sự kiện Life OS' });
    const first = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher); expect(first.status).toBe(200); expect(first.body?.synced).toBe(1); expect(data.events.has('local')).toBe(true);
    const imported = [...data.events.values()].find(row => row.google_event_id === 'a')!; expect(imported.user_id).toBe(userA); expect(imported.title).toBe('Họp A'); expect(imported.date).toBe('2026-12-21'); expect(imported.start_time).toBe('09:00'); expect(imported.google_read_only).toBe(true);
    const second = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher); expect(second.body?.synced).toBe(1); expect([...data.events.values()].filter(row => row.google_event_id === 'a')).toHaveLength(1);
    expect(data.events.has(googleCalendarEventId(userB, 'a@example.test', 'a'))).toBe(false);
  });

  it('keeps two connected Life OS accounts and their calendars separate', async () => {
    const data = fake(); await connected(data, userA); await connected(data, userB);
    expect(data.connections.get(userA)?.google_email).toBe('a@example.test'); expect(data.connections.get(userB)?.google_email).toBe('b@example.test');
    await processGoogleCalendarRequest({ method: 'POST', headers: auth(userA), body: { action: 'sync' } }, env, data.fetcher); await processGoogleCalendarRequest({ method: 'POST', headers: auth(userB), body: { action: 'sync' } }, env, data.fetcher);
    expect([...data.events.values()].filter(row => row.user_id === userA).map(row => row.title)).toEqual(['Họp A']); expect([...data.events.values()].filter(row => row.user_id === userB).map(row => row.title)).toEqual(['Họp B']);
    const statusA = await processGoogleCalendarRequest({ method: 'GET', headers: auth(userA) }, env, data.fetcher); expect(JSON.stringify(statusA.body)).not.toContain('b@example.test');
  });

  it('reuses a same-account encrypted refresh token when Google omits a new one', async () => {
    const data = fake(); await connected(data); const previous = data.connections.get(userA)!.refresh_token_cipher; data.options.returnRefresh = false; const second = await connected(data); expect(second.status).toBe(200); expect(data.connections.get(userA)!.refresh_token_cipher).toBe(previous);
  });

  it('removes stale copies for the current calendar, including events moved outside the window', async () => {
    const data = fake(); await connected(data); data.events.set('stale', { id: 'stale', user_id: userA, google_event_id: 'old', google_calendar_id: 'a@example.test', date: '2020-01-01' }); data.events.set('foreign', { id: 'foreign', user_id: userB, google_event_id: 'old', google_calendar_id: 'a@example.test' });
    const result = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher); expect(result.body?.removed).toBe(1); expect(data.events.has('stale')).toBe(false); expect(data.events.has('foreign')).toBe(true);
  });

  it('disconnects only imported copies and revokes the user token', async () => {
    const data = fake(); await connected(data); data.events.set('local', { id: 'local', user_id: userA, title: 'Local' }); data.events.set('imported', { id: 'imported', user_id: userA, google_event_id: 'a', google_calendar_id: 'a@example.test' }); data.events.set('foreign', { id: 'foreign', user_id: userB, google_event_id: 'b', google_calendar_id: 'b@example.test' });
    const result = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'disconnect' } }, env, data.fetcher); expect(result.status).toBe(200); expect(data.connections.has(userA)).toBe(false); expect(data.events.has('local')).toBe(true); expect(data.events.has('imported')).toBe(false); expect(data.events.has('foreign')).toBe(true); expect(data.calls.some(call => call.url.includes('/revoke'))).toBe(true);
  });

  it('maps all-day dates and gives different users different event IDs', () => {
    const event = mapGoogleCalendarEvent(userA, 'calendar', { id: 'same', summary: 'Nghỉ', start: { date: '2026-12-21' }, end: { date: '2026-12-23' } });
    expect(event?.date).toBe('2026-12-21'); expect(event?.end_date).toBe('2026-12-22'); expect(event?.start_time).toBeNull(); expect(event?.google_read_only).toBe(true);
    expect(googleCalendarEventId(userA, 'calendar', 'same')).not.toBe(googleCalendarEventId(userB, 'calendar', 'same'));
  });

  it('treats old grants as read-only and upgrades only after explicit reauthorization', async () => {
    const data = fake(); await connected(data); data.connections.get(userA)!.granted_scopes = null;
    expect((await processGoogleCalendarRequest({ method: 'GET', headers: auth() }, env, data.fetcher)).body?.canEdit).toBe(false);
    const denied = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', title: 'Đổi' } }, env, data.fetcher); expect(denied.status).toBe(403); expect(denied.body?.code).toBe('GOOGLE_CALENDAR_EDIT_PERMISSION'); expect(data.calls.some(call => call.method === 'PATCH' && call.url.includes('/calendar/v3/'))).toBe(false);
    data.options.returnRefresh = false; const upgraded = await connected(data); expect(upgraded.body?.canEdit).toBe(true); expect(data.connections.get(userA)!.granted_scopes).toContain('calendar.events');
  });

  it('verifies token scopes when Google omits them from the token response', async () => {
    const data = fake(); data.options.includeTokenScope = false; const result = await connected(data); expect(result.body?.canEdit).toBe(true); expect(data.calls.some(call => call.url.includes('/tokeninfo'))).toBe(true);
    data.options.scopes = 'openid email https://www.googleapis.com/auth/calendar.readonly'; const readonly = await connected(data); expect(readonly.body?.canEdit).toBe(false);
  });

  it('patches only changed fields on the owned primary event and updates the local copy', async () => {
    const data = fake(); await connected(data); await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher);
    const result = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', title: 'Họp mới', description: 'Ghi chú mới', etag: '"v1"' } }, env, data.fetcher);
    expect(result.status).toBe(200); expect(result.body).toMatchObject({ connected: true, canEdit: true, updated: true });
    const patch = data.calls.find(call => call.method === 'PATCH' && call.url.includes('/calendar/v3/'))!; expect(new URL(patch.url).pathname).toBe('/calendar/v3/calendars/a%40example.test/events/a'); expect(new URL(patch.url).searchParams.get('sendUpdates')).toBe('none'); expect(patch.headers?.['if-match']).toBe('"v1"'); expect(patch.body).toEqual({ summary: 'Họp mới', description: 'Ghi chú mới' });
    expect(data.googleEvents.get(userA)![0]).toMatchObject({ summary: 'Họp mới', description: 'Ghi chú mới', attendees: [{ email: 'guest@example.test' }] });
    const local = data.events.get(googleCalendarEventId(userA, 'a@example.test', 'a'))!; expect(local).toMatchObject({ title: 'Họp mới', description: 'Ghi chú mới', google_etag: '"v2"', google_read_only: true });
    expect(data.calls.some(call => ['DELETE', 'PUT', 'POST'].includes(call.method) && call.url.includes('/calendar/v3/'))).toBe(false);
  });

  it('patches timed and all-day dates with Vietnam time and exclusive Google end dates', async () => {
    const data = fake(); await connected(data); await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher);
    const timed = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', startDate: '2026-12-22', endDate: '2026-12-22', startTime: '10:30', endTime: '11:45', allDay: false } }, env, data.fetcher); expect(timed.status).toBe(200);
    expect(data.calls.find(call => call.method === 'PATCH' && call.url.includes('/calendar/v3/'))!.body).toEqual({ start: { dateTime: '2026-12-22T10:30:00+07:00', timeZone: 'Asia/Ho_Chi_Minh' }, end: { dateTime: '2026-12-22T11:45:00+07:00', timeZone: 'Asia/Ho_Chi_Minh' } });
    const allDay = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', startDate: '2026-12-23', endDate: '2026-12-25', allDay: true } }, env, data.fetcher); expect(allDay.status).toBe(200);
    expect(data.calls.filter(call => call.method === 'PATCH' && call.url.includes('/calendar/v3/'))[1].body).toEqual({ start: { date: '2026-12-23' }, end: { date: '2026-12-26' } });
    const local = data.events.get(googleCalendarEventId(userA, 'a@example.test', 'a'))!; expect(local).toMatchObject({ date: '2026-12-23', end_date: '2026-12-25', start_time: null, end_time: null });
  });

  it('rejects foreign events, invalid edits and locked events without writing to Google', async () => {
    const data = fake(); await connected(data); await connected(data, userB); await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher); await processGoogleCalendarRequest({ method: 'POST', headers: auth(userB), body: { action: 'sync' } }, env, data.fetcher);
    const foreign = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'b', calendarId: 'b@example.test', title: 'Không được' } }, env, data.fetcher); expect(foreign.status).toBe(404);
    expect((await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', startDate: '2026-12-22', endDate: '2026-12-21', allDay: true } }, env, data.fetcher)).status).toBe(400);
    expect((await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', startDate: '2026-02-30' } }, env, data.fetcher)).status).toBe(400);
    data.googleEvents.get(userA)![0].locked = true; expect((await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', title: 'Không được' } }, env, data.fetcher)).status).toBe(403);
    expect(data.calls.some(call => call.method === 'PATCH' && call.url.includes('/calendar/v3/'))).toBe(false);
  });

  it('detects stale ETags and refreshes the local copy without overwriting Google changes', async () => {
    const data = fake(); await connected(data); await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher);
    data.googleEvents.get(userA)![0].etag = '"v2"'; data.googleEvents.get(userA)![0].summary = 'Đã sửa ở Google';
    const conflict = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', title: 'Bản cũ', etag: '"v1"' } }, env, data.fetcher); expect(conflict.status).toBe(409); expect(conflict.body?.code).toBe('GOOGLE_CALENDAR_EVENT_CONFLICT'); expect(data.calls.some(call => call.method === 'PATCH' && call.url.includes('/calendar/v3/'))).toBe(false); expect(data.events.get(googleCalendarEventId(userA, 'a@example.test', 'a'))?.title).toBe('Đã sửa ở Google');
  });

  it('targets a recurring instance only and reports a Google write if the local update fails', async () => {
    const data = fake(); data.googleEvents.get(userA)![0].id = 'master_20261221T020000Z'; data.googleEvents.get(userA)![0].recurringEventId = 'master'; await connected(data); await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher);
    data.options.failLocalUpdate = true; const result = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'master_20261221T020000Z', title: 'Một lần' } }, env, data.fetcher); expect(result.status).toBe(502); expect(result.body?.code).toBe('GOOGLE_CALENDAR_LOCAL_UPDATE_FAILED'); expect(new URL(data.calls.find(call => call.method === 'PATCH' && call.url.includes('/calendar/v3/'))!.url).pathname).toContain('/events/master_20261221T020000Z'); expect(data.googleEvents.get(userA)![0].summary).toBe('Một lần');
  });

  it('downgrades edit capability when Google explicitly reports insufficient scope', async () => {
    const data = fake(); await connected(data); await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher); data.options.patchStatus = 403; data.options.patchError = { error: { errors: [{ reason: 'insufficientPermissions' }] } };
    const denied = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', title: 'Đổi' } }, env, data.fetcher); expect(denied.status).toBe(403); expect(denied.body?.code).toBe('GOOGLE_CALENDAR_EDIT_PERMISSION'); expect((await processGoogleCalendarRequest({ method: 'GET', headers: auth() }, env, data.fetcher)).body?.canEdit).toBe(false);
  });
});
