import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSession } from './supabase';
import { GoogleCalendarRequestError, getGoogleCalendarStatus, updateGoogleCalendarEvent } from './google-calendar';

vi.mock('./supabase', () => ({ getSession: vi.fn() }));
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
beforeEach(() => { vi.resetAllMocks(); vi.mocked(getSession).mockResolvedValue({ access_token: 'session' } as any); });
afterEach(() => vi.unstubAllGlobals());

describe('Google Calendar authenticated client', () => {
  it('preserves edit capability and never exposes tokens', async () => {
    const fetcher = vi.fn().mockResolvedValue(json({ configured: true, connected: true, canEdit: false, googleEmail: 'lan@example.test', access_token: 'secret' })); vi.stubGlobal('fetch', fetcher);
    expect(await getGoogleCalendarStatus()).toEqual({ configured: true, connected: true, canEdit: false, googleEmail: 'lan@example.test' });
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe('Bearer session');
  });

  it('posts only supported edits and the ETag to the same-origin API', async () => {
    const fetcher = vi.fn().mockResolvedValue(json({ configured: true, connected: true, canEdit: true, updated: true })); vi.stubGlobal('fetch', fetcher);
    expect(await updateGoogleCalendarEvent({ eventId: 'g1', title: 'Mới', description: '', allDay: true, startDate: '2026-12-21', endDate: '2026-12-22', etag: '"v1"' })).toMatchObject({ updated: true, canEdit: true });
    const [url, init] = fetcher.mock.calls[0]; expect(url).toBe('/api/google-calendar'); expect(init.method).toBe('POST'); expect(init.credentials).toBe('same-origin'); expect(JSON.parse(init.body)).toEqual({ action: 'update_event', eventId: 'g1', title: 'Mới', description: '', allDay: true, startDate: '2026-12-21', endDate: '2026-12-22', etag: '"v1"' });
  });

  it('preserves permission and conflict codes for actionable UI feedback', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: 'Cấp quyền sửa', code: 'GOOGLE_CALENDAR_EDIT_PERMISSION' }, 403)));
    try { await updateGoogleCalendarEvent({ eventId: 'g1', title: 'Mới' }); throw new Error('Expected failure'); }
    catch (error) { expect(error).toBeInstanceOf(GoogleCalendarRequestError); expect(error).toMatchObject({ message: 'Cấp quyền sửa', code: 'GOOGLE_CALENDAR_EDIT_PERMISSION', status: 403 }); }
  });

  it('requires a Life OS session before sending an edit', async () => {
    vi.mocked(getSession).mockResolvedValue(null); const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    await expect(updateGoogleCalendarEvent({ eventId: 'g1', title: 'Mới' })).rejects.toThrow('đăng nhập Life OS'); expect(fetcher).not.toHaveBeenCalled();
  });
});
