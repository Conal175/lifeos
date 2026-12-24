import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Finance } from './Finance';

const addRecord = vi.fn();
const refetch = vi.fn();
let fetchError: Error | null = null;
let budgets: { category: string; name: string }[] = [];
let transactions: any[] = [];
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'budgets' ? budgets : transactions, isLoading: false, addRecord, updateRecord: vi.fn(), deleteRecord: vi.fn(), error: table === 'transactions' ? fetchError : null, mutationError: addRecord.mock.calls.length ? new Error('Failed to fetch') : null, isSaving: false, refetch }) }));

afterEach(() => { cleanup(); addRecord.mockReset(); refetch.mockReset(); fetchError = null; budgets = []; transactions = []; });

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
  it('shows historical transactions, supports one-sided dates and accent-insensitive search', () => {
    transactions = [{ id: 'old', type: 'income', amount: 100, category: 'Lãi ngân hàng', description: 'Ăn uống cũ', date: '2020-01-01', tags: [] }, { id: 'new', type: 'transfer', amount: 50, category: 'Khác', description: 'Chuyển nội bộ', date: '2026-12-20', tags: [] }];
    render(<Finance />);
    expect(screen.getByText('Ăn uống cũ')).toBeTruthy();
    expect(screen.getByText('Toàn bộ lịch sử; không có số dư đầu kỳ/tài khoản.')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Tìm kiếm...'), { target: { value: 'an uong' } });
    expect(screen.getByText('Ăn uống cũ')).toBeTruthy(); expect(screen.queryByText('Chuyển nội bộ')).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Tìm kiếm...'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/ }));
    fireEvent.change(screen.getByLabelText('Khoảng ngày'), { target: { value: 'custom' } });
    expect(screen.getByText('Chọn ít nhất một ngày để lọc.', { selector: 'td' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2020-01-01' } });
    expect(screen.getByText('Ăn uống cũ')).toBeTruthy(); expect(screen.queryByText('Chuyển nội bộ')).toBeNull();
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2021-01-01' } });
    expect(screen.getByRole('alert').textContent).toContain('Ngày bắt đầu');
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
