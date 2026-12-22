import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuickAdd } from './QuickAdd';

const data = vi.hoisted(() => ({ add: vi.fn(), budgets: [] as any[] }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'budgets' ? data.budgets : [], addRecord: (record: any) => data.add(table, record), isSaving: false, mutationError: null }) }));

beforeEach(() => { data.add.mockReset(); data.add.mockResolvedValue(true); data.budgets = []; });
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

  it('creates a note title from content and defaults an event to one hour', async () => {
    page(); fireEvent.click(screen.getByRole('button', { name: 'Ghi chú' }));
    fireEvent.change(screen.getByLabelText('Nội dung ghi chú'), { target: { value: 'Ý tưởng mới' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm ghi chú' }));
    await waitFor(() => expect(data.add).toHaveBeenCalledWith('notes', expect.objectContaining({ title: 'Ý tưởng mới', content: 'Ý tưởng mới' })));
    fireEvent.click(screen.getByRole('button', { name: 'Sự kiện' }));
    fireEvent.change(screen.getByLabelText('Tên sự kiện'), { target: { value: 'Họp' } });
    expect((screen.getByLabelText('Bắt đầu') as HTMLInputElement).value).toBe('09:00');
    expect((screen.getByLabelText('Kết thúc') as HTMLInputElement).value).toBe('10:00');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm sự kiện' }));
    await waitFor(() => expect(data.add).toHaveBeenCalledWith('events', expect.objectContaining({ title: 'Họp', startDate: expect.stringContaining('T09:00'), endDate: expect.stringContaining('T10:00') })));
  });

  it('locks quick journal entries by default', async () => {
    page(); fireEvent.click(screen.getByRole('button', { name: 'Nhật ký' }));
    fireEvent.change(screen.getByLabelText('Nội dung nhật ký'), { target: { value: 'Một ngày tốt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhật ký' }));
    await waitFor(() => expect(data.add).toHaveBeenCalledWith('journal', expect.objectContaining({ content: 'Một ngày tốt', locked: true })));
  });
});
