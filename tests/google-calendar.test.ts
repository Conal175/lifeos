// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { googleCalendarEventId, mapGoogleCalendarEvent, processGoogleCalendarRequest, type GoogleCalendarFetcher } from '../server/google-calendar';

const userA = '00000000-0000-4000-8000-000000000001';
const userB = '00000000-0000-4000-8000-000000000002';
const env = { SUPABASE_URL: 'https://supabase.test', SUPABASE_ANON_KEY: 'anon', GOOGLE_CALENDAR_CLIENT_ID: 'client', GOOGLE_CALENDAR_CLIENT_SECRET: 'secret', GOOGLE_CALENDAR_REDIRECT_URI: 'https://lifeos.test/api/google-calendar/callback', GOOGLE_CALENDAR_ENCRYPTION_KEY: 'a-long-random-encryption-key-for-tests-only' };
const auth = (user = userA) => ({ authorization: `Bearer token-${user}` });
const response = (data: unknown, status = 200) => new Response(data === null ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

function fake() {
  const connections = new Map<string, Record<string, any>>(); const events = new Map<string, Record<string, any>>(); const calls: { url: string; method: string; body?: any; headers?: Record<string, string> }[] = []; const options = { returnRefresh: true, includeTokenScope: true, scopes: 'openid email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events', patchStatus: 200, patchError: {} as Record<string, unknown>, failLocalUpdate: false, missingEventEndDate: false, version: 1 };
  const calendars = new Map<string, any[]>([[userA, [{ id: 'a@example.test', summary: 'Lịch A', primary: true, accessRole: 'owner', timeZone: 'Asia/Ho_Chi_Minh' }]], [userB, [{ id: 'b@example.test', summary: 'Lịch B', primary: true, accessRole: 'owner', timeZone: 'Asia/Ho_Chi_Minh' }]]]);
  const googleEvents = new Map<string, any[]>([[userA, [{ id: 'a', etag: '"v1"', summary: 'Họp A', description: '<p>Ghi chú gốc</p>', start: { dateTime: '2026-12-21T02:00:00Z' }, end: { dateTime: '2026-12-21T03:00:00Z' }, htmlLink: 'https://www.google.com/calendar/event?eid=a', attendees: [{ email: 'guest@example.test' }] }]], [userB, [{ id: 'b', etag: '"v1"', summary: 'Họp B', start: { date: '2026-12-22' }, end: { date: '2026-12-23' } }]]]);
  const eventsFor = (owner: string, calendar: string) => { const primary = owner === userA ? 'a@example.test' : 'b@example.test'; return googleEvents.get(calendar === primary ? owner : `${owner}:${calendar}`) || []; };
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
      const origin = url.searchParams.get('google_origin'); const recurring = url.searchParams.get('google_recurring_event_id'); const date = url.searchParams.get('date');
      const matches = (row: Record<string, any>) => row.user_id === owner && (!calendar || calendar.startsWith('eq.') && row.google_calendar_id === decodeURIComponent(calendar.slice(3)) || calendar.startsWith('neq.') && row.google_calendar_id !== decodeURIComponent(calendar.slice(4))) && (!eventId || eventId === 'not.is.null' && Boolean(row.google_event_id) || eventId === 'is.null' && !row.google_event_id || eventId.startsWith('eq.') && row.google_event_id === decodeURIComponent(eventId.slice(3))) && (!id || id.startsWith('eq.') && row.id === decodeURIComponent(id.slice(3)) || id.startsWith('in.') && id.slice(4,-1).split(',').includes(row.id)) && (!origin || origin.startsWith('eq.') && row.google_origin === decodeURIComponent(origin.slice(3))) && (!recurring || recurring.startsWith('eq.') && row.google_recurring_event_id === decodeURIComponent(recurring.slice(3))) && (!date || date.startsWith('gte.') && row.date >= decodeURIComponent(date.slice(4)));
      if (method === 'GET') return response([...events.values()].filter(matches));
      if (method === 'POST') { if (options.missingEventEndDate && Array.isArray(body) && body.some(row => 'end_date' in row)) return response({ code: 'PGRST204', message: "Could not find the 'end_date' column of 'events' in the schema cache" }, 400); for (const row of body) events.set(row.id, { ...events.get(row.id), ...row }); return response(null, 204); }
      if (method === 'PATCH') { if (options.failLocalUpdate) return response({}, 500); for (const [key, row] of events) if (matches(row)) events.set(key, { ...row, ...body }); return response(null, 204); }
      if (method === 'DELETE') {
        const calendar = url.searchParams.get('google_calendar_id'); const ids = url.searchParams.get('id');
        for (const [id, row] of events) if (matches(row) && row.google_event_id && (!ids || ids.slice(4, -1).split(',').includes(id))) events.delete(id);
        return response(null, 204);
      }
    }
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/token') { const code = new URLSearchParams(String(body)).get('code') || ''; const suffix = code === `code-${userB}` ? 'B' : 'A'; return response({ access_token: `access-${suffix}`, ...(options.returnRefresh ? { refresh_token: `refresh-${suffix}` } : {}), ...(options.includeTokenScope ? { scope: options.scopes } : {}), expires_in: 3600 }); }
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/tokeninfo') return response({ scope: options.scopes });
    if (url.hostname === 'www.googleapis.com' && url.pathname === '/oauth2/v2/userinfo') return response({ email: headers.authorization === 'Bearer access-B' ? 'b@example.test' : 'a@example.test' });
    if (url.pathname === '/calendar/v3/users/me/calendarList/primary') return response(headers.authorization === 'Bearer access-B' ? { id: 'b@example.test', summary: 'Lịch B', timeZone: 'Asia/Ho_Chi_Minh' } : { id: 'a@example.test', summary: 'Lịch A', timeZone: 'Asia/Ho_Chi_Minh' });
    if (url.pathname === '/calendar/v3/users/me/calendarList') { const owner = headers.authorization === 'Bearer access-B' ? userB : userA; return response({ items: calendars.get(owner) || [] }); }
    if (url.pathname.startsWith('/calendar/v3/users/me/calendarList/')) { const owner = headers.authorization === 'Bearer access-B' ? userB : userA; const id = decodeURIComponent(url.pathname.split('/').pop() || ''); const item = calendars.get(owner)?.find(item => item.id === id); if (item && method === 'PATCH') { Object.assign(item, body); return response(item); } }
    if (url.pathname === '/calendar/v3/calendars' && method === 'POST') { const owner = headers.authorization === 'Bearer access-B' ? userB : userA; const item = { ...body, id: `calendar-${options.version++}`, accessRole: 'owner' }; calendars.get(owner)!.push(item); googleEvents.set(`${owner}:${item.id}`, []); return response(item); }
    if (url.pathname.startsWith('/calendar/v3/calendars/') && !url.pathname.includes('/events')) { const owner = headers.authorization === 'Bearer access-B' ? userB : userA; const id = decodeURIComponent(url.pathname.split('/').pop() || ''); const list = calendars.get(owner)!; const item = list.find(item => item.id === id); if (!item) return response({}, 404); if (method === 'PATCH') { Object.assign(item, body); return response(item); } if (method === 'DELETE') { list.splice(list.indexOf(item), 1); return response(null, 204); } }
    if (url.pathname.startsWith('/calendar/v3/calendars/') && url.pathname.endsWith('/events')) { const owner = headers.authorization === 'Bearer access-B' ? userB : userA; const calendar = decodeURIComponent(url.pathname.split('/')[4]); const list = eventsFor(owner, calendar); if (method === 'POST') { const event = { ...body, id: `new-${options.version++}`, etag: `"v${options.version}"` }; list.push(event); return response(event); } const query = url.searchParams.get('q'); return response({ items: query ? list.filter(item => String(item.summary || '').toLowerCase().includes(query.toLowerCase())) : list }); }
    if (url.pathname.startsWith('/calendar/v3/calendars/') && url.pathname.includes('/events/')) {
      const owner = headers.authorization === 'Bearer access-B' ? userB : userA; const calendar = decodeURIComponent(url.pathname.split('/')[4]); const list = eventsFor(owner, calendar); const eventId = decodeURIComponent(url.pathname.split('/').pop() || ''); const event = list.find(item => item.id === eventId);
      if (!event) return response({}, 404);
      if (method === 'GET') return response(event);
      if (method === 'DELETE') { list.splice(list.indexOf(event), 1); return response(null, 204); }
      if (method === 'PATCH') {
        if (options.patchStatus !== 200) return response(options.patchError, options.patchStatus);
        if (headers['if-match'] && headers['if-match'] !== event.etag) return response({}, 412);
        options.version++; Object.assign(event, body, { etag: `"v${options.version}"` }); return response(event);
      }
    }
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/revoke') return response({});
    return response({}, 404);
  });
  return { fetcher, connections, events, calls, googleEvents, calendars, options };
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
    expect(url.hostname).toBe('accounts.google.com'); expect(url.searchParams.get('scope')?.split(' ')).toEqual(['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar']); expect(url.searchParams.get('include_granted_scopes')).toBe('false'); expect(url.searchParams.get('prompt')).toContain('select_account'); expect(url.searchParams.get('code_challenge_method')).toBe('S256'); expect(url.searchParams.get('state')).toBeTruthy();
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

  it('maps timed events from any calendar to Vietnam and preserves source and subminute data', () => {
    const event = mapGoogleCalendarEvent(userA, 'utc', { id: 'utc', start: { dateTime: '2026-12-20T17:30:10Z', timeZone: 'UTC' }, end: { dateTime: '2026-12-20T17:30:40Z', timeZone: 'UTC' } }, 'Asia/Ho_Chi_Minh', { id: 'utc', summary: 'UTC', timeZone: 'UTC' });
    expect(event).toMatchObject({ date: '2026-12-21', end_date: '2026-12-21', start_time: '00:30:10', end_time: '00:30:40', google_data: { timeZone: 'UTC', endTimeZone: 'UTC' } });
    const floating = mapGoogleCalendarEvent(userA, 'utc', { id: 'floating', start: { dateTime: '2026-12-20T17:30:00', timeZone: 'UTC' }, end: { dateTime: '2026-12-20T18:30:00', timeZone: 'UTC' } }, 'Asia/Ho_Chi_Minh');
    expect(floating).toMatchObject({ date: '2026-12-21', start_time: '00:30', end_time: '01:30' });
  });

  it('keeps UTC calendar imports and edits aligned with Vietnam wall time', async () => {
    const data = fake(); data.calendars.get(userA)!.push({ id: 'utc', summary: 'UTC', accessRole: 'owner', timeZone: 'UTC' }); data.googleEvents.set(`${userA}:utc`, [{ id: 'utc-event', summary: 'UTC event', start: { dateTime: '2026-12-21T02:00:00Z', timeZone: 'UTC' }, end: { dateTime: '2026-12-21T03:00:00Z', timeZone: 'UTC' } }]); await connected(data);
    await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher);
    expect(data.events.get(googleCalendarEventId(userA, 'utc', 'utc-event'))).toMatchObject({ date: '2026-12-21', start_time: '09:00', end_time: '10:00' });
    const updated = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', calendarId: 'utc', eventId: 'utc-event', startDate: '2026-12-21', endDate: '2026-12-21', startTime: '10:00', endTime: '11:00' } }, env, data.fetcher);
    expect(updated.status).toBe(200); expect(data.calls.find(call => call.method === 'PATCH' && call.url.includes('/calendars/utc/'))!.body).toEqual({ start: { dateTime: '2026-12-21T03:00:00+00:00', timeZone: 'UTC' }, end: { dateTime: '2026-12-21T04:00:00+00:00', timeZone: 'UTC' } });
    const created = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'create_event', calendarId: 'utc', title: 'Tạo', startDate: '2026-12-21', endDate: '2026-12-21', startTime: '09:00', endTime: '10:00' } }, env, data.fetcher);
    expect(created.status).toBe(200); expect(data.calls.find(call => call.method === 'POST' && call.url.includes('/calendars/utc/'))!.body).toMatchObject({ start: { dateTime: '2026-12-21T02:00:00+00:00', timeZone: 'UTC' }, end: { dateTime: '2026-12-21T03:00:00+00:00', timeZone: 'UTC' } });
  });

  it('preserves daylight-saving offsets when writing a Vietnam wall time to a source calendar', async () => {
    const data = fake(); data.calendars.get(userA)!.push({ id: 'ny', summary: 'New York', accessRole: 'owner', timeZone: 'America/New_York' }); data.googleEvents.set(`${userA}:ny`, [{ id: 'summer', start: { dateTime: '2026-07-21T02:00:00Z', timeZone: 'America/New_York' }, end: { dateTime: '2026-07-21T03:00:00Z', timeZone: 'America/New_York' } }, { id: 'winter', start: { dateTime: '2026-12-21T02:00:00Z', timeZone: 'America/New_York' }, end: { dateTime: '2026-12-21T03:00:00Z', timeZone: 'America/New_York' } }]); await connected(data);
    const summer = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', calendarId: 'ny', eventId: 'summer', startDate: '2026-07-21', endDate: '2026-07-21', startTime: '10:00', endTime: '11:00' } }, env, data.fetcher); expect(summer.status).toBe(200); expect(data.calls.find(call => call.method === 'PATCH' && call.url.includes('/events/summer'))!.body).toEqual({ start: { dateTime: '2026-07-20T23:00:00-04:00', timeZone: 'America/New_York' }, end: { dateTime: '2026-07-21T00:00:00-04:00', timeZone: 'America/New_York' } });
    const winter = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', calendarId: 'ny', eventId: 'winter', startDate: '2026-12-21', endDate: '2026-12-21', startTime: '09:00', endTime: '10:00' } }, env, data.fetcher); expect(winter.status).toBe(200); expect(data.calls.find(call => call.method === 'PATCH' && call.url.includes('/events/winter'))!.body).toEqual({ start: { dateTime: '2026-12-20T21:00:00-05:00', timeZone: 'America/New_York' }, end: { dateTime: '2026-12-20T22:00:00-05:00', timeZone: 'America/New_York' } });
  });

  it('preserves useful description links and decodes HTML entities without rendering markup', () => {
    const event = mapGoogleCalendarEvent(userA, 'calendar', { id: 'rich', description: '<p>Xin ch&#224;o &amp; h&#x1eb9;n gặp</p><a href="https://example.test/doc?a=1&amp;b=2">Tài liệu</a><br><a href="https://example.test">https://example.test</a>', start: { date: '2026-12-21' } });
    expect(event?.description).toBe('Xin chào & hẹn gặp\nTài liệu (https://example.test/doc?a=1&b=2)\nhttps://example.test');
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

  it('syncs secondary and shared calendars without deleting copies from another calendar', async () => {
    const data = fake(); data.calendars.get(userA)!.push({ id: 'team', summary: 'Nhóm', accessRole: 'writer', timeZone: 'Asia/Ho_Chi_Minh' }, { id: 'shared', summary: 'Chia sẻ', accessRole: 'reader', timeZone: 'Asia/Ho_Chi_Minh' }); data.googleEvents.set(`${userA}:team`, [{ id: 'same', etag: 'v1', summary: 'Nhóm', start: { date: '2026-12-21' }, end: { date: '2026-12-22' } }]); data.googleEvents.set(`${userA}:shared`, [{ id: 'same', etag: 'v2', summary: 'Chia sẻ', start: { date: '2026-12-21' }, end: { date: '2026-12-22' } }]); await connected(data);
    const result = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher); expect(result.status).toBe(200); expect(result.body).toMatchObject({ synced: 3, removed: 0, calendarsSynced: 3 }); expect(data.events.has(googleCalendarEventId(userA, 'team', 'same'))).toBe(true); expect(data.events.has(googleCalendarEventId(userA, 'shared', 'same'))).toBe(true); expect(data.events.get(googleCalendarEventId(userA, 'team', 'same'))?.google_calendar_name).toBe('Nhóm');
    const denied = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', calendarId: 'shared', eventId: 'same', title: 'Không được' } }, env, data.fetcher); expect(denied.status).toBe(403);
  });

  it('reports a missing end_date for holiday calendars and recovers on the next sync after migration', async () => {
    const data = fake(); data.googleEvents.set(userA, []);
    const calendars = [{ id: 'en.vietnamese#holiday@group.v.calendar.google.com', summary: 'Holidays in Vietnam', accessRole: 'reader', timeZone: 'Asia/Ho_Chi_Minh' }, { id: 'vi.vietnamese#holiday@group.v.calendar.google.com', summary: 'Ngày lễ ở Việt Nam', accessRole: 'reader', timeZone: 'Asia/Ho_Chi_Minh' }];
    data.calendars.get(userA)!.push(...calendars);
    for (const calendar of calendars) data.googleEvents.set(`${userA}:${calendar.id}`, [{ id: '20261224_holiday', summary: 'Holiday', start: { date: '2026-12-24' }, end: { date: '2026-12-25' } }]);
    await connected(data); data.options.missingEventEndDate = true;
    const failed = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher);
    expect(failed.status).toBe(200); expect(failed.body).toMatchObject({ synced: 0, calendarsSynced: 1 }); expect(failed.body?.warnings).toEqual(calendars.map(calendar => `${calendar.summary}: Cơ sở dữ liệu chưa có cột ngày kết thúc sự kiện. Hãy áp dụng migration Google Calendar đợt 7 rồi thử lại.`)); expect(data.events.size).toBe(0);
    data.options.missingEventEndDate = false;
    const recovered = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher);
    expect(recovered.status).toBe(200); expect(recovered.body).toMatchObject({ synced: 2, calendarsSynced: 3, lastError: null }); expect(recovered.body?.warnings).toBeUndefined(); expect(data.events.size).toBe(2);
    for (const calendar of calendars) expect(data.events.get(googleCalendarEventId(userA, calendar.id, '20261224_holiday'))).toMatchObject({ google_calendar_id: calendar.id, date: '2026-12-24', end_date: '2026-12-24', google_read_only: true });
    const repeated = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher); expect(repeated.body).toMatchObject({ synced: 2, calendarsSynced: 3 }); expect(data.events.size).toBe(2);
  });

  it('creates, edits and deletes in a selected secondary calendar and preserves rich fields', async () => {
    const data = fake(); data.calendars.get(userA)!.push({ id: 'team', summary: 'Nhóm', accessRole: 'writer', timeZone: 'Asia/Ho_Chi_Minh' }); data.googleEvents.set(`${userA}:team`, []); await connected(data); await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher);
    const created = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'create_event', calendarId: 'team', title: 'Sự kiện mới', startDate: '2026-12-21', endDate: '2026-12-21', startTime: '10:00', endTime: '11:00', location: 'Hà Nội', attendees: [{ email: 'guest@example.test' }], reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] }, transparency: 'transparent', visibility: 'private', color: '#5484ed', addConference: true, notifyGuests: true } }, env, data.fetcher); expect(created.status).toBe(200); expect(created.body).toMatchObject({ created: true, calendarId: 'team' }); const eventId = String(created.body?.eventId); const request = data.calls.find(call => call.method === 'POST' && call.url.includes('/calendars/team/events'))!; expect(new URL(request.url).searchParams.get('sendUpdates')).toBe('all'); expect(new URL(request.url).searchParams.get('conferenceDataVersion')).toBe('1'); expect(request.body).toMatchObject({ summary: 'Sự kiện mới', location: 'Hà Nội', colorId: '9', transparency: 'transparent', visibility: 'private', attendees: [{ email: 'guest@example.test' }], reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] } });
    const updated = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', calendarId: 'team', eventId, location: 'Đà Nẵng', guestsCanModify: true } }, env, data.fetcher); expect(updated.status).toBe(200); expect(data.googleEvents.get(`${userA}:team`)![0]).toMatchObject({ location: 'Đà Nẵng', guestsCanModify: true, attendees: [{ email: 'guest@example.test' }] });
    const removed = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'delete_event', calendarId: 'team', eventId } }, env, data.fetcher); expect(removed.status).toBe(200); expect(removed.body?.deleted).toBe(true); expect(data.googleEvents.get(`${userA}:team`)).toHaveLength(0); expect(data.events.has(googleCalendarEventId(userA, 'team', eventId))).toBe(false);
  });

  it('supports all-day recurrence, full-history queries and search across calendars', async () => {
    const data = fake(); data.calendars.get(userA)!.push({ id: 'team', summary: 'Nhóm', accessRole: 'owner' }); data.googleEvents.set(`${userA}:team`, [{ id: 'holiday', summary: 'Nghỉ lễ', start: { date: '2026-12-21' }, end: { date: '2026-12-22' } }]); await connected(data);
    const sync = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync', full: true } }, env, data.fetcher); expect(sync.body?.calendarsSynced).toBe(2); const eventCalls = data.calls.filter(call => call.url.includes('/events') && call.method === 'GET'); expect(eventCalls.every(call => !new URL(call.url).searchParams.has('timeMin'))).toBe(true);
    const search = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'search_events', query: 'Nghỉ' } }, env, data.fetcher); expect(search.status).toBe(200); expect(search.body?.events).toEqual([expect.objectContaining({ title: 'Nghỉ lễ', google_calendar_id: 'team' })]);
    const create = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'create_event', calendarId: 'team', title: 'Lặp', startDate: '2026-12-21', endDate: '2026-12-22', allDay: true, recurring: 'weekly|2027-01-01' } }, env, data.fetcher); expect(create.status).toBe(200); expect(data.calls.find(call => call.method === 'POST' && call.url.includes('/calendars/team/events'))!.body).toMatchObject({ start: { date: '2026-12-21' }, end: { date: '2026-12-23' }, recurrence: ['RRULE:FREQ=WEEKLY;UNTIL=20270101'] });
  });

  it('creates, renames and deletes secondary calendars only with management scope', async () => {
    const data = fake(); data.options.scopes += ' https://www.googleapis.com/auth/calendar'; await connected(data); const created = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'manage_calendar', operation: 'create', summary: 'Lịch mới' } }, env, data.fetcher); expect(created.status).toBe(200); expect(created.body?.saved).toBe(true); const id = String(created.body?.calendarId); expect(data.calendars.get(userA)!.some(item => item.id === id && item.summary === 'Lịch mới')).toBe(true); const renamed = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'manage_calendar', operation: 'update', calendarId: id, summary: 'Đổi tên' } }, env, data.fetcher); expect(renamed.status).toBe(200); expect(data.calendars.get(userA)!.find(item => item.id === id)?.summary).toBe('Đổi tên'); const deleted = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'manage_calendar', operation: 'delete', calendarId: id } }, env, data.fetcher); expect(deleted.status).toBe(200); expect(data.calendars.get(userA)!.some(item => item.id === id)).toBe(false); const primary = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'manage_calendar', operation: 'delete', calendarId: 'a@example.test' } }, env, data.fetcher); expect(primary.status).toBe(400);
  });

  it('splits recurring series for future edits and deletes a whole series without affecting another calendar', async () => {
    const data = fake(); const master = { id: 'master', etag: '"v1"', summary: 'Chuỗi', start: { date: '2026-12-21' }, end: { date: '2026-12-22' }, recurrence: ['RRULE:FREQ=DAILY;COUNT=5'] }; const instance = { id: 'master_20261223', etag: '"v2"', summary: 'Chuỗi', start: { date: '2026-12-23' }, end: { date: '2026-12-24' }, recurringEventId: 'master', originalStartTime: { date: '2026-12-23' } }; data.googleEvents.set(userA, [master, instance]); await connected(data); await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher);
    const result = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: instance.id, title: 'Từ đây', scope: 'future' } }, env, data.fetcher); expect(result.status).toBe(200); expect(master.recurrence).toEqual(['RRULE:FREQ=DAILY;UNTIL=20261222']); const created = data.googleEvents.get(userA)!.find(item => item.id !== 'master' && item.id !== instance.id)!; expect(created).toMatchObject({ summary: 'Từ đây', recurrence: ['RRULE:FREQ=DAILY;COUNT=3'] });
    const deleted = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'delete_event', eventId: instance.id, scope: 'all' } }, env, data.fetcher); expect(deleted.status).toBe(200); expect(data.googleEvents.get(userA)!.some(item => item.id === 'master')).toBe(false); expect(data.events.has(googleCalendarEventId(userA, 'a@example.test', instance.id))).toBe(false);
  });

  it('downgrades edit capability when Google explicitly reports insufficient scope', async () => {
    const data = fake(); await connected(data); await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'sync' } }, env, data.fetcher); data.options.patchStatus = 403; data.options.patchError = { error: { errors: [{ reason: 'insufficientPermissions' }] } };
    const denied = await processGoogleCalendarRequest({ method: 'POST', headers: auth(), body: { action: 'update_event', eventId: 'a', title: 'Đổi' } }, env, data.fetcher); expect(denied.status).toBe(403); expect(denied.body?.code).toBe('GOOGLE_CALENDAR_EDIT_PERMISSION'); expect((await processGoogleCalendarRequest({ method: 'GET', headers: auth() }, env, data.fetcher)).body?.canEdit).toBe(false);
  });
});
