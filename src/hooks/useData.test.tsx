import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tableQueryKey, useTableData } from './useData';
import { fetchUserData, insertData } from '../lib/supabase';

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../lib/supabase', () => ({ fetchUserData: vi.fn(), insertData: vi.fn(), updateData: vi.fn(), deleteData: vi.fn() }));

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { client, wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> };
}

beforeEach(() => vi.resetAllMocks());

describe('table data', () => {
  it('keys by table, user, date column and range', () => {
    expect(tableQueryKey('transactions', 'one', 'date', 60)).not.toEqual(tableQueryKey('transactions', 'one', 'date', 365));
    expect(tableQueryKey('transactions', 'one', 'date', 60)).not.toEqual(tableQueryKey('transactions', 'two', 'date', 60));
    expect(tableQueryKey('transactions', 'one', 'date', 60)).not.toEqual(tableQueryKey('transactions', 'one', 'createdAt', 60));
  });
  it('does not turn a network failure into an empty successful result and can retry', async () => {
    vi.mocked(fetchUserData).mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce([{ id: '1' }]);
    const { wrapper } = setup();
    const { result } = renderHook(() => useTableData('transactions', 'date', 60), { wrapper });
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.data).toBeUndefined();
    await act(async () => { await result.current.refetch(); });
    await waitFor(() => expect(result.current.data).toEqual([{ id: '1' }]));
  });
  it('uses explicit AI IDs as idempotent inserts', async () => {
    vi.mocked(fetchUserData).mockResolvedValue([]);
    vi.mocked(insertData).mockResolvedValue(undefined);
    const { wrapper } = setup();
    const { result } = renderHook(() => useTableData('tasks'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => { await result.current.addRecord({ id: 'stable-id', title: 'Việc' }); });
    expect(insertData).toHaveBeenCalledWith('tasks', { id: 'stable-id', title: 'Việc', userId: 'user-1' }, true);
  });
  it('awaits mutations and reports failures without success', async () => {
    vi.mocked(fetchUserData).mockResolvedValue([]);
    vi.mocked(insertData).mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce(undefined);
    const { wrapper } = setup();
    const { result } = renderHook(() => useTableData('notes'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    let saved = true;
    await act(async () => { saved = await result.current.addRecord({ title: 'note' }); });
    expect(saved).toBe(false);
    await waitFor(() => expect(result.current.mutationError).toBeTruthy());
    await act(async () => { saved = await result.current.addRecord({ title: 'note' }); });
    expect(saved).toBe(true);
  });
});
