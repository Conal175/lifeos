import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ from: vi.fn(), updateGoogle: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: mocks.from }) }));
vi.mock('./google-calendar', () => ({ updateGoogleCalendarEvent: mocks.updateGoogle }));
let updateData: typeof import('./supabase').updateData; let deleteData: typeof import('./supabase').deleteData;

function source(row: Record<string, unknown>) {
  const update = vi.fn(() => ({ eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: 'local' }, error: null }) }) }) }));
  const remove = vi.fn(() => ({ eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: 'local' }, error: null }) }) }) }));
  mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }), update, delete: remove });
  return { update, remove };
}

beforeAll(async () => { vi.stubEnv('VITE_SUPABASE_URL', 'https://supabase.test'); vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon'); ({ updateData, deleteData } = await import('./supabase')); });
beforeEach(() => { vi.clearAllMocks(); mocks.updateGoogle.mockResolvedValue({ updated: true }); });
afterAll(() => vi.unstubAllEnvs());

describe('Google event routing in Supabase helpers', () => {
  it('routes imported edits to Google rather than writing a divergent local copy', async () => {
    const { update } = source({ id: 'local', google_event_id: 'g1', google_etag: 'v1' });
    await updateData('events', 'local', { title: 'Mới', startDate: '2026-12-21T10:00', endDate: '2026-12-21T11:00' });
    expect(mocks.updateGoogle).toHaveBeenCalledWith({ eventId: 'g1', etag: 'v1', title: 'Mới', startDate: '2026-12-21', startTime: '10:00', endDate: '2026-12-21', endTime: '11:00' }); expect(update).not.toHaveBeenCalled();
  });

  it('refuses Google deletion and preserves local event writes', async () => {
    const imported = source({ id: 'local', google_event_id: 'g1' }); await expect(deleteData('events', 'local')).rejects.toThrow('Không thể xóa sự kiện Google'); expect(imported.remove).not.toHaveBeenCalled();
    const local = source({ id: 'local' }); await updateData('events', 'local', { title: 'Life OS' }); expect(local.update).toHaveBeenCalledWith({ title: 'Life OS' }); expect(mocks.updateGoogle).not.toHaveBeenCalled();
  });
});
