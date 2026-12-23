import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ from: vi.fn(), updateGoogle: vi.fn(), deleteGoogle: vi.fn(), createGoogle: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: mocks.from }) }));
vi.mock('./google-calendar', () => ({ updateGoogleCalendarEvent: mocks.updateGoogle, deleteGoogleCalendarEvent: mocks.deleteGoogle, createGoogleCalendarEvent: mocks.createGoogle }));
let updateData: typeof import('./supabase').updateData; let deleteData: typeof import('./supabase').deleteData; let insertData: typeof import('./supabase').insertData;

function source(row: Record<string, unknown>) {
  const update = vi.fn(() => ({ eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: 'local' }, error: null }) }) }) }));
  const remove = vi.fn(() => ({ eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: 'local' }, error: null }) }) }) }));
  mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }), update, delete: remove });
  return { update, remove };
}

beforeAll(async () => { vi.stubEnv('VITE_SUPABASE_URL', 'https://supabase.test'); vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon'); ({ updateData, deleteData, insertData } = await import('./supabase')); });
beforeEach(() => { vi.clearAllMocks(); mocks.updateGoogle.mockResolvedValue({ updated: true }); mocks.deleteGoogle.mockResolvedValue({ deleted: true }); mocks.createGoogle.mockResolvedValue({ created: true, eventId: 'new', calendarId: 'secondary' }); });
afterAll(() => vi.unstubAllEnvs());

describe('Google event routing in Supabase helpers', () => {
  it('routes imported edits to Google rather than writing a divergent local copy', async () => {
    const { update } = source({ id: 'local', google_event_id: 'g1', google_etag: 'v1' });
    await updateData('events', 'local', { title: 'Mới', startDate: '2026-12-21T10:00', endDate: '2026-12-21T11:00' });
    expect(mocks.updateGoogle).toHaveBeenCalledWith({ eventId: 'g1', etag: 'v1', title: 'Mới', startDate: '2026-12-21', startTime: '10:00', endDate: '2026-12-21', endTime: '11:00' }); expect(update).not.toHaveBeenCalled();
  });

  it('routes Google deletion and preserves local event writes', async () => {
    const imported = source({ id: 'local', google_event_id: 'g1', google_calendar_id: 'secondary', google_etag: 'v1' }); await deleteData('events', 'local'); expect(mocks.deleteGoogle).toHaveBeenCalledWith({ eventId: 'g1', calendarId: 'secondary', etag: 'v1' }); expect(imported.remove).not.toHaveBeenCalled();
    const local = source({ id: 'local' }); await updateData('events', 'local', { title: 'Life OS' }); expect(local.update).toHaveBeenCalledWith({ title: 'Life OS' }); expect(mocks.updateGoogle).not.toHaveBeenCalled();
  });

  it('creates directly in a selected Google calendar and links a native event when requested', async () => {
    await insertData('events', { id: 'local', title: 'Mới', startDate: '2026-12-21T10:00', endDate: '2026-12-21T11:00', googleCalendarId: 'secondary' });
    expect(mocks.createGoogle).toHaveBeenCalledWith(expect.objectContaining({ calendarId: 'secondary', localId: 'local', title: 'Mới', startDate: '2026-12-21', startTime: '10:00' }));
    const local = source({ id: 'local', title: 'Cũ', date: '2026-12-21' }); await updateData('events', 'local', { googleCalendarId: 'secondary', title: 'Mới' }); expect(mocks.createGoogle).toHaveBeenLastCalledWith(expect.objectContaining({ calendarId: 'secondary', localId: 'local', title: 'Mới' })); expect(local.update).not.toHaveBeenCalled();
  });
});
