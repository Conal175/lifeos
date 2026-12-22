import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, useApp } from './AppContext';
import { fetchUserProfile, supabase, updateUserProfile } from '../lib/supabase';
import { DEFAULT_AI_PREFERENCES } from '../../shared/ai-settings';

vi.mock('../lib/supabase', () => ({ supabase: { auth: { getSession: vi.fn() } }, onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }), signOut: vi.fn(), fetchUserProfile: vi.fn(), updateUserProfile: vi.fn() }));

const sessionUser = { id: 'user-1', email: 'lan@example.com', user_metadata: { full_name: 'Lan' } };
const profile = { full_name: 'Lan Lưu', avatar: 2, notifications: { email: true, push: true, reminders: true }, settings: { theme: 'light', language: 'vi', currency: 'VND', fiscalYearStart: 1 } };
const wrapper = ({ children }: { children: ReactNode }) => <AppProvider>{children}</AppProvider>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: sessionUser } }, error: null } as any);
});
afterEach(cleanup);

describe('App profile', () => {
  it('keeps the authenticated session when fetching fails and retries explicitly', async () => {
    vi.mocked(fetchUserProfile).mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce(profile);
    const { result } = renderHook(() => useApp(), { wrapper });
    await waitFor(() => expect(result.current.profileError).toBeTruthy());
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.user?.name).toBe('Lan');
    await act(async () => { await result.current.retryProfile(); });
    await waitFor(() => expect(result.current.user?.name).toBe('Lan Lưu'));
    expect(result.current.profileError).toBeNull();
  });
  it('loads and saves AI preferences in the existing profile settings', async () => {
    const ai = { ...DEFAULT_AI_PREFERENCES, model: 'gemini-helium', tone: 'professional' as const };
    vi.mocked(fetchUserProfile).mockResolvedValue({ ...profile, settings: { ...profile.settings, ai } });
    vi.mocked(updateUserProfile).mockResolvedValue({});
    const { result } = renderHook(() => useApp(), { wrapper });
    await waitFor(() => expect(result.current.user?.settings.ai).toEqual(ai));
    const changed = { ...ai, responseLength: 'detailed' as const };
    await act(async () => { await result.current.updateUser({ settings: { ...result.current.user!.settings, ai: changed } }); });
    expect(updateUserProfile).toHaveBeenCalledWith('user-1', expect.objectContaining({ settings: expect.objectContaining({ ai: changed, currency: 'VND' }) }));
    expect(result.current.user?.settings.ai).toEqual(changed);
  });

  it('does not replace the saved user when an update fails', async () => {
    vi.mocked(fetchUserProfile).mockResolvedValue(profile);
    vi.mocked(updateUserProfile).mockRejectedValue(new Error('Failed to fetch'));
    const { result } = renderHook(() => useApp(), { wrapper });
    await waitFor(() => expect(result.current.user?.name).toBe('Lan Lưu'));
    await act(async () => { await expect(result.current.updateUser({ name: 'Mới' })).rejects.toThrow('Failed to fetch'); });
    expect(result.current.user?.name).toBe('Lan Lưu');
  });
});
