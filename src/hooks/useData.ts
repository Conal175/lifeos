import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchUserData, insertData, updateData, deleteData } from '../lib/supabase';
import { useApp } from '../context/AppContext';
import { generateId } from '../utils/storage';

const EMPTY_DATA: never[] = [];

export function tableQueryKey(tableName: string, userId?: string, dateColumn?: string, daysLimit?: number) {
  return [tableName, userId ?? null, dateColumn ?? null, dateColumn ? daysLimit ?? 30 : null] as const;
}

export function useTableData<T>(tableName: string, dateColumn?: string, daysLimit?: number, enabled = true) {
  const { user } = useApp();
  const queryClient = useQueryClient();
  const scope = [tableName, user?.id] as const;
  const invalidate = () => queryClient.invalidateQueries({ queryKey: scope });

  const query = useQuery({
    queryKey: tableQueryKey(tableName, user?.id, dateColumn, daysLimit),
    queryFn: () => fetchUserData<T>(tableName, user!.id, dateColumn, daysLimit),
    enabled: !!user?.id && enabled,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const addMutation = useMutation({
    mutationFn: (newData: Record<string, unknown>) => {
      if (!user?.id) throw new Error('Bạn cần đăng nhập trước khi lưu dữ liệu.');
      return insertData(tableName, { ...newData, userId: user.id, id: newData.id || generateId() }, typeof newData.id === 'string');
    },
    onSuccess: invalidate,
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) => updateData(tableName, id, data),
    onSuccess: invalidate,
  });
  const deleteMutation = useMutation({ mutationFn: (id: string) => deleteData(tableName, id), onSuccess: invalidate });

  const resetErrors = () => { addMutation.reset(); updateMutation.reset(); deleteMutation.reset(); };
  const addRecord = async (data: Record<string, unknown>): Promise<boolean> => {
    resetErrors();
    try { await addMutation.mutateAsync(data); return true; } catch { return false; }
  };
  const updateRecord = async (data: { id: string; data: Record<string, unknown> }): Promise<boolean> => {
    resetErrors();
    try { await updateMutation.mutateAsync(data); return true; } catch { return false; }
  };
  const deleteRecord = async (id: string): Promise<boolean> => {
    resetErrors();
    try { return await deleteMutation.mutateAsync(id); } catch { return false; }
  };

  return {
    data: query.error && query.data === undefined ? undefined : query.data ?? EMPTY_DATA as T[],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    mutationError: addMutation.error ?? updateMutation.error ?? deleteMutation.error,
    isSaving: addMutation.isPending || updateMutation.isPending || deleteMutation.isPending,
    addRecord, updateRecord, deleteRecord,
  };
}
