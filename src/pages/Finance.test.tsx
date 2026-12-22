import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Finance } from './Finance';

const addRecord = vi.fn();
const refetch = vi.fn();
let fetchError: Error | null = null;
let budgets: { category: string; name: string }[] = [];
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'budgets' ? budgets : [], isLoading: false, addRecord, updateRecord: vi.fn(), deleteRecord: vi.fn(), error: table === 'transactions' ? fetchError : null, mutationError: addRecord.mock.calls.length ? new Error('Failed to fetch') : null, isSaving: false, refetch }) }));

afterEach(() => { cleanup(); addRecord.mockReset(); refetch.mockReset(); fetchError = null; budgets = []; });

describe('Finance form', () => {
  it('uses a loaded budget category rather than the initial placeholder', async () => {
    addRecord.mockResolvedValue(true);
    const { rerender } = render(<Finance />);
    budgets = [{ category: 'Ăn uống', name: 'Ăn uống' }]; rerender(<Finance />);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm giao dịch' }));
    expect((screen.getByLabelText('Danh mục giao dịch') as HTMLSelectElement).value).toBe('Ăn uống');
    fireEvent.change(screen.getByPlaceholderText('Số tiền *'), { target: { value: '123' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Thêm giao dịch' })[1]);
    await waitFor(() => expect(addRecord).toHaveBeenCalledWith(expect.objectContaining({ category: 'Ăn uống' })));
  });

  it('keeps entered data and the modal open when saving fails', async () => {
    addRecord.mockResolvedValue(false);
    render(<Finance />);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm giao dịch' }));
    fireEvent.change(screen.getByPlaceholderText('Số tiền *'), { target: { value: '123' } });
    fireEvent.change(screen.getByPlaceholderText('Mô tả...'), { target: { value: 'Kiểm tra mạng' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Thêm giao dịch' })[1]);
    await waitFor(() => expect(addRecord).toHaveBeenCalledOnce());
    expect((screen.getByPlaceholderText('Mô tả...') as HTMLInputElement).value).toBe('Kiểm tra mạng');
    expect(screen.getByPlaceholderText('Số tiền *')).toBeTruthy();
  });
  it('shows a retry instead of treating a fetch failure as an empty ledger', () => {
    fetchError = new Error('Failed to fetch');
    render(<Finance />);
    expect(screen.getByRole('alert').textContent).toContain('Không thể kết nối');
    expect(screen.queryByText('Không có giao dịch nào')).toBeNull();
    expect(screen.getByText('Không thể hiển thị giao dịch. Vui lòng thử lại.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});
