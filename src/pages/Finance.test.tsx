import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Finance } from './Finance';

const addRecord = vi.fn(); const updateRecord = vi.fn(); const deleteRecord = vi.fn(); const refetch = vi.fn();
let fetchError: Error | null = null;
let budgets: { category: string; name: string }[] = [];
let transactions: any[] = [];
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'budgets' ? budgets : transactions, isLoading: false, addRecord, updateRecord, deleteRecord, error: table === 'transactions' ? fetchError : null, mutationError: addRecord.mock.calls.length && addRecord.mock.results.at(-1)?.value === false ? new Error('Failed to fetch') : null, isSaving: false, refetch }) }));

const transaction = (id: string, data: Record<string, unknown> = {}) => ({ id, type: 'expense', amount: 100, category: 'Ăn uống', description: '', date: '2026-12-21', tags: [], ...data });
const open = () => { fireEvent.click(screen.getByRole('button', { name: 'Thêm giao dịch' })); return screen.getByRole('dialog'); };
const submit = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm giao dịch' }));

afterEach(() => { cleanup(); vi.useRealTimers(); sessionStorage.clear(); addRecord.mockReset(); updateRecord.mockReset(); deleteRecord.mockReset(); refetch.mockReset(); fetchError = null; budgets = []; transactions = []; });

describe('Finance form', () => {
  it('uses a loaded budget category and captures Vietnam date/time when opened, not when saved', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-20T17:05:09Z')); addRecord.mockResolvedValue(true);
    const { rerender } = render(<Finance />); budgets = [{ category: 'Ăn uống', name: 'Ăn uống' }]; rerender(<Finance />);
    const dialog = open();
    expect((within(dialog).getByLabelText('Danh mục giao dịch') as HTMLSelectElement).value).toBe('Ăn uống');
    expect((within(dialog).getByLabelText('Ngày giao dịch') as HTMLInputElement).value).toBe('2026-12-21');
    expect((within(dialog).getByLabelText('Giờ giao dịch') as HTMLInputElement).value).toBe('00:05:09');
    vi.setSystemTime(new Date('2026-12-21T12:30:00Z'));
    fireEvent.change(within(dialog).getByPlaceholderText('Số tiền *'), { target: { value: '50.000' } }); submit(dialog);
    await waitFor(() => expect(addRecord).toHaveBeenCalledWith(expect.objectContaining({ amount: 50000, category: 'Ăn uống', date: '2026-12-21', time: '00:05:09' })));
  });

  it('allows editing date/time before creation and preserves data when saving fails', async () => {
    addRecord.mockResolvedValue(false); render(<Finance />); const dialog = open();
    fireEvent.change(within(dialog).getByPlaceholderText('Số tiền *'), { target: { value: '123' } });
    fireEvent.change(within(dialog).getByPlaceholderText('Mô tả...'), { target: { value: 'Kiểm tra mạng' } });
    fireEvent.change(within(dialog).getByLabelText('Ngày giao dịch'), { target: { value: '2026-12-19' } });
    fireEvent.change(within(dialog).getByLabelText('Giờ giao dịch'), { target: { value: '18:42:17' } }); submit(dialog);
    await waitFor(() => expect(addRecord).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-19', time: '18:42:17' })));
    expect((within(dialog).getByPlaceholderText('Mô tả...') as HTMLInputElement).value).toBe('Kiểm tra mạng'); expect(screen.getByRole('dialog')).toBeTruthy(); expect(within(dialog).getByRole('alert').textContent).toContain('Dữ liệu đã nhập vẫn được giữ');
  });

  it('keeps a dirty draft when closed and clears entry details only after save-and-add succeeds', async () => {
    addRecord.mockResolvedValue(true); budgets = [{ category: 'Ăn uống', name: 'Ăn uống' }]; render(<Finance />); let dialog = open();
    fireEvent.change(within(dialog).getByPlaceholderText('Số tiền *'), { target: { value: '25000' } }); fireEvent.change(within(dialog).getByPlaceholderText('Mô tả...'), { target: { value: 'Cà phê' } });
    fireEvent.keyDown(window, { key: 'Escape' }); expect(screen.queryByRole('dialog')).toBeNull(); dialog = open();
    expect((within(dialog).getByPlaceholderText('Mô tả...') as HTMLInputElement).value).toBe('Cà phê');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu & thêm tiếp' }));
    await waitFor(() => expect(addRecord).toHaveBeenCalledOnce());
    expect((within(dialog).getByPlaceholderText('Số tiền *') as HTMLInputElement).value).toBe(''); expect((within(dialog).getByPlaceholderText('Mô tả...') as HTMLInputElement).value).toBe(''); expect((within(dialog).getByLabelText('Danh mục giao dịch') as HTMLSelectElement).value).toBe('Ăn uống');
  });

  it('defaults to the current month, keeps all-time available and supports one-sided dates and accent-insensitive search', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-21T05:00:00Z'));
    transactions = [transaction('old', { type: 'income', category: 'Lãi ngân hàng', description: 'Ăn uống cũ', date: '2020-01-01' }), transaction('new', { type: 'transfer', category: 'Khác', description: 'Chuyển nội bộ mẫu', date: '2026-12-20' })];
    render(<Finance />); expect(screen.queryByText('Ăn uống cũ')).toBeNull(); expect(screen.getByText('Tháng 12/2026 · 1 giao dịch')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả thời gian' })); expect(screen.getByText('Ăn uống cũ')).toBeTruthy(); expect(screen.getByText('Toàn bộ lịch sử; không có số dư đầu kỳ/tài khoản.')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Tìm mô tả, danh mục hoặc số tiền'), { target: { value: 'an uong' } }); expect(screen.getByText('Ăn uống cũ')).toBeTruthy(); expect(screen.queryByText('Chuyển nội bộ mẫu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa tìm kiếm' })); fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/ })); fireEvent.change(screen.getByLabelText('Khoảng ngày'), { target: { value: 'custom' } });
    expect(screen.getByText('Chọn ít nhất một ngày để lọc.', { selector: 'td' })).toBeTruthy(); fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2020-01-01' } }); expect(screen.getByText('Ăn uống cũ')).toBeTruthy(); expect(screen.queryByText('Chuyển nội bộ mẫu')).toBeNull();
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2021-01-01' } }); expect(screen.getByRole('alert').textContent).toContain('Ngày bắt đầu');
  });

  it('preserves an existing transaction time when editing other fields', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-21T05:00:00Z')); updateRecord.mockResolvedValue(true);
    transactions = [transaction('timed', { description: 'Cà phê', time: '18:42:17' })]; render(<Finance />);
    fireEvent.click(screen.getByRole('button', { name: 'Sửa giao dịch: Cà phê' })); const dialog = screen.getByRole('dialog'); expect((within(dialog).getByLabelText('Giờ giao dịch') as HTMLInputElement).value).toBe('18:42:17');
    fireEvent.change(within(dialog).getByLabelText('Mô tả giao dịch'), { target: { value: 'Cà phê chiều' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Cập nhật' }));
    await waitFor(() => expect(updateRecord).toHaveBeenCalledWith({ id: 'timed', data: expect.objectContaining({ description: 'Cà phê chiều', time: '18:42:17' }) }));
  });

  it('remembers explicitly selected filters when returning to the page', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-21T05:00:00Z'));
    transactions = [transaction('old', { description: 'Giao dịch cũ', date: '2020-01-01' })]; const first = render(<Finance />); fireEvent.click(screen.getByRole('button', { name: 'Tất cả thời gian' })); first.unmount();
    render(<Finance />); expect(screen.getByText('Giao dịch cũ')).toBeTruthy(); expect(screen.getByRole('button', { name: 'Tất cả thời gian' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('shows a retry instead of treating a fetch failure as an empty ledger', () => {
    fetchError = new Error('Failed to fetch'); render(<Finance />);
    expect(screen.getByRole('alert').textContent).toContain('Không thể kết nối'); expect(screen.queryByText('Chưa có giao dịch nào')).toBeNull(); expect(screen.getByText('Không thể hiển thị giao dịch. Vui lòng thử lại.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' })); expect(refetch).toHaveBeenCalledOnce();
  });

  it('confirms ordinary deletion and keeps linked transactions read-only with source links', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-21T05:00:00Z')); deleteRecord.mockResolvedValue(true);
    transactions = [transaction('ordinary', { description: 'Cà phê', amount: 50000 }), transaction('fund', { type: 'transfer', description: 'Quỹ', savingsMovementId: 'm', transferDirection: 'deposit' }), transaction('debt', { type: 'transfer', description: 'Nợ', debtPaymentId: 'p', transferDirection: 'debt_collection' })];
    render(<Finance />); expect(screen.queryByRole('button', { name: 'Xóa giao dịch: Quỹ' })).toBeNull(); expect(screen.queryByRole('button', { name: 'Sửa giao dịch: Nợ' })).toBeNull();
    expect(screen.getByRole('link', { name: /Từ quỹ tiết kiệm · Nạp tiền/ }).getAttribute('href')).toBe('/investments?tab=savings'); expect(screen.getByRole('link', { name: /Từ khoản nợ · Thu nợ/ }).getAttribute('href')).toBe('/budgets?tab=debts');
    expect(screen.getAllByText('Thu nợ').length).toBeGreaterThan(0);
    const totals = screen.getByRole('region', { name: 'Tổng theo bộ lọc' });
    expect(within(totals).getByText('+100 ₫')).toBeTruthy(); expect(within(totals).getByText('-50.000 ₫')).toBeTruthy(); expect(within(totals).getByText('100 ₫')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa giao dịch: Cà phê' })); expect(deleteRecord).not.toHaveBeenCalled(); const dialog = screen.getByRole('alertdialog'); expect(within(dialog).getByText(/50.000/)).toBeTruthy(); fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' })); expect(deleteRecord).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa giao dịch: Cà phê' })); fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Xóa giao dịch' })); await waitFor(() => expect(deleteRecord).toHaveBeenCalledWith('ordinary'));
  });
});
