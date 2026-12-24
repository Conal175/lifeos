import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuickAdd } from './QuickAdd';

const data = vi.hoisted(() => ({ add: vi.fn(), budgets: [] as any[], journal: [] as any[] }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'budgets' ? data.budgets : table === 'journal' ? data.journal : [], addRecord: (record: any) => data.add(table, record), isSaving: false, mutationError: null }) }));

beforeEach(() => { data.add.mockReset(); data.add.mockResolvedValue(true); data.budgets = []; data.journal = []; });
afterEach(cleanup);
function page() { return render(<MemoryRouter><QuickAdd onClose={vi.fn()} /></MemoryRouter>); }

describe('global quick add', () => {
  it('saves a task without leaving the current page', async () => {
    page();
    fireEvent.change(screen.getByLabelText('Tên công việc'), { target: { value: 'Gọi khách' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm công việc' }));
    await waitFor(() => expect(data.add).toHaveBeenCalledOnce());
    expect(data.add.mock.calls[0]).toEqual(['tasks', expect.objectContaining({ title: 'Gọi khách', status: 'todo', priority: 'medium' })]);
    expect(screen.getByRole('status').textContent).toContain('Đã thêm công việc');
  });

  it('uses budget categories and validates transaction amounts', async () => {
    data.budgets = [{ category: 'Ăn uống' }]; page();
    fireEvent.click(screen.getByRole('button', { name: 'Giao dịch' }));
    fireEvent.change(screen.getByLabelText('Số tiền (₫)'), { target: { value: '25000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm giao dịch' }));
    await waitFor(() => expect(data.add).toHaveBeenCalledWith('transactions', expect.objectContaining({ amount: 25000, category: 'Ăn uống', type: 'expense' })));
  });

  it('removes notes and defaults an event to one hour', async () => {
    page(); expect(screen.queryByRole('button', { name: 'Ghi chú' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sự kiện' }));
    fireEvent.change(screen.getByLabelText('Tên sự kiện'), { target: { value: 'Họp' } });
    expect((screen.getByLabelText('Bắt đầu') as HTMLInputElement).value).toBe('09:00');
    expect((screen.getByLabelText('Kết thúc') as HTMLInputElement).value).toBe('10:00');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm sự kiện' }));
    await waitFor(() => expect(data.add).toHaveBeenCalledWith('events', expect.objectContaining({ title: 'Họp', startDate: expect.stringContaining('T09:00'), endDate: expect.stringContaining('T10:00') })));
  });

  it('offers existing entries for the same day without automatically selecting one', () => {
    data.journal = [{ id: 'one', date: '2026-12-21' }, { id: 'two', date: '2026-12-21' }]; page(); fireEvent.click(screen.getByRole('button', { name: 'Nhật ký' })); fireEvent.change(screen.getByLabelText('Ngày'), { target: { value: '2026-12-21' } });
    expect(screen.getByText(/Đã có 2 bài trong ngày này/)).toBeTruthy(); expect(screen.getByRole('link', { name: 'Mở bài 1' }).getAttribute('href')).toBe('/journal?entry=one'); expect(screen.getByRole('link', { name: 'Mở bài 2' }).getAttribute('href')).toBe('/journal?entry=two'); expect(screen.getByRole('link', { name: 'Xem các bài trong ngày' }).getAttribute('href')).toBe('/journal?date=2026-12-21');
  });

  it('locks quick journal entries by default', async () => {
    page(); fireEvent.click(screen.getByRole('button', { name: 'Nhật ký' }));
    fireEvent.change(screen.getByLabelText('Nội dung nhật ký'), { target: { value: 'Một ngày tốt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhật ký' }));
    await waitFor(() => expect(data.add).toHaveBeenCalledWith('journal', expect.objectContaining({ content: 'Một ngày tốt', locked: true, mood: null })));
  });
});
