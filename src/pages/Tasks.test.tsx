import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Tasks } from './Tasks';
import { calendarDate, getDaysAgo, getLocalDateString } from '../utils/date';

const data = vi.hoisted(() => ({ tasks: [] as any[], add: vi.fn(), update: vi.fn(), remove: vi.fn(), refetch: vi.fn() }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'tasks' ? data.tasks : [], isLoading: false, addRecord: data.add, updateRecord: data.update, deleteRecord: data.remove, error: null, mutationError: null, isSaving: false, refetch: data.refetch }) }));

const task = (id: string, title: string, dueDate: string, extra = {}) => ({ id, title, dueDate, priority: 'medium', status: 'todo', completed: false, subtasks: [], description: '', category: 'Công việc', ...extra });
function mobile(value: boolean) { Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockImplementation(() => ({ matches: value, addEventListener: vi.fn(), removeEventListener: vi.fn() })) }); }
function page(path = '/tasks') { return render(<MemoryRouter initialEntries={[path]}><Tasks /></MemoryRouter>); }

beforeEach(() => { data.tasks = []; data.add.mockReset(); data.add.mockResolvedValue(true); data.update.mockReset(); data.update.mockResolvedValue(true); data.remove.mockReset(); data.remove.mockResolvedValue(true); data.refetch.mockReset(); mobile(false); });
afterEach(() => { cleanup(); delete (window as any).matchMedia; });

describe('task quick workflows', () => {
  it('adds a task from the quick form and keeps filters/search visible', async () => {
    page();
    expect(screen.getByRole('button', { name: 'Hôm nay' })).toBeTruthy();
    expect(screen.getByLabelText('Tìm công việc')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Thêm công việc nhanh'), { target: { value: '  Gọi khách  ' } });
    fireEvent.submit(screen.getByLabelText('Thêm công việc nhanh').closest('form')!);
    await waitFor(() => expect(data.add).toHaveBeenCalledOnce());
    expect(data.add.mock.calls[0][0]).toMatchObject({ title: 'Gọi khách', dueDate: getLocalDateString(), status: 'todo' });
    expect((screen.getByLabelText('Thêm công việc nhanh') as HTMLInputElement).value).toBe('');
  });

  it('applies today/overdue filters from dashboard links and excludes completed work', () => {
    data.tasks = [task('today', 'Việc hôm nay', getLocalDateString()), task('late', 'Việc quá hạn', calendarDate(getDaysAgo(1))), task('done', 'Đã xong', getLocalDateString(), { status: 'done', completed: true })];
    page('/tasks?filter=overdue');
    expect(screen.getByText('Việc quá hạn')).toBeTruthy();
    expect(screen.queryByText('Việc hôm nay')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hôm nay' }));
    expect(screen.getByText('Việc hôm nay')).toBeTruthy();
    expect(screen.queryByText('Việc quá hạn')).toBeNull();
    expect(screen.queryByText('Đã xong')).toBeNull();
  });

  it('renders touch cards and completes a task on mobile', async () => {
    mobile(true); data.tasks = [task('today', 'Việc di động', getLocalDateString())]; page();
    const list = screen.getByRole('list', { name: 'Công việc trên điện thoại' });
    fireEvent.click(within(list).getByRole('button', { name: 'Hoàn thành: Việc di động' }));
    await waitFor(() => expect(data.update).toHaveBeenCalledWith({ id: 'today', data: expect.objectContaining({ completed: true, status: 'done' }) }));
  });

  it('adds an undated task quickly and exposes upcoming work through filters and stats', async () => {
    data.tasks = [task('future', 'Việc tuần sau', '2099-12-31'), task('none', 'Công việc không có hạn', ''), task('done', 'Đã hoàn thành', '2099-12-31', { status: 'done', completed: true })];
    page('/tasks?filter=upcoming');
    expect(screen.getByText('Việc tuần sau')).toBeTruthy(); expect(screen.queryByText('Công việc không có hạn')).toBeNull(); expect(screen.queryByText('Đã hoàn thành')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Lọc thống kê: Tổng cộng/ }));
    expect(screen.getByText('Công việc không có hạn')).toBeTruthy(); expect(screen.getByText('Đã hoàn thành')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Thêm công việc nhanh'), { target: { value: 'Việc mới' } }); fireEvent.change(screen.getByLabelText('Hạn công việc nhanh'), { target: { value: 'none' } }); fireEvent.submit(screen.getByLabelText('Thêm công việc nhanh').closest('form')!);
    await waitFor(() => expect(data.add).toHaveBeenCalledWith(expect.objectContaining({ title: 'Việc mới', dueDate: null })));
    expect(screen.getByText('Đã thêm công việc.')).toBeTruthy();
  });

  it('uses clickable status stats and prioritizes overdue and today in All', () => {
    data.tasks = [task('future', 'Tương lai', '2099-12-31'), task('today', 'Việc hôm nay', getLocalDateString()), task('late', 'Việc trễ', calendarDate(getDaysAgo(2))), task('progress', 'Đang xử lý', '', { status: 'in_progress' }), task('done', 'Đã xong', '', { status: 'done', completed: true })];
    page();
    const table = screen.getByRole('table'); const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0].textContent).toContain('Việc trễ'); expect(rows[1].textContent).toContain('Việc hôm nay'); expect(rows[rows.length - 1].textContent).toContain('Đã xong');
    fireEvent.click(screen.getByRole('button', { name: /Lọc thống kê: Đang làm/ })); expect(screen.getByText('Đang xử lý')).toBeTruthy(); expect(screen.queryByText('Tương lai')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Lọc thống kê: Hoàn thành/ })); expect(screen.getByText('Đã xong')).toBeTruthy(); expect(screen.queryByText('Đang xử lý')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Lọc thống kê: Sắp tới/ })); expect(screen.getByText('Tương lai')).toBeTruthy(); expect(screen.queryByText('Đã xong')).toBeNull();
  });

  it('postpones a task to tomorrow and restores a deleted task with its original ID and steps', async () => {
    const step = { id: 's1', title: 'Bước cũ', completed: true, status: 'done' };
    data.tasks = [task('task', 'Việc cần dời', getLocalDateString(), { subtasks: [step], createdAt: '2026-01-01T00:00:00Z' })]; page();
    fireEvent.click(screen.getByRole('button', { name: 'Dời sang ngày mai: Việc cần dời' }));
    await waitFor(() => expect(data.update).toHaveBeenCalledWith({ id: 'task', data: { dueDate: calendarDate(getDaysAgo(-1)) } }));
    expect(screen.getByText('Đã dời công việc sang ngày mai.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa: Việc cần dời' }));
    await waitFor(() => expect(data.remove).toHaveBeenCalledWith('task'));
    expect(await screen.findByText(/Đã xóa “Việc cần dời”/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }));
    await waitFor(() => expect(data.add).toHaveBeenCalledWith(expect.objectContaining({ id: 'task', title: 'Việc cần dời', subtasks: [step], createdAt: '2026-01-01T00:00:00Z' })));
    expect(screen.getByText('Đã khôi phục công việc.')).toBeTruthy();
  });

  it('shows subtask progress and synchronizes parent and step completion', async () => {
    const a = { id: 'a', title: 'Bước A', completed: true, status: 'done' }; const b = { id: 'b', title: 'Bước B', completed: false, status: 'todo' };
    data.tasks = [task('task', 'Việc có bước', getLocalDateString(), { subtasks: [a, b] })]; page();
    expect(screen.getByText('1/2 bước · 50%')).toBeTruthy(); expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
    fireEvent.click(screen.getByRole('button', { name: 'Mở các bước: Việc có bước' })); fireEvent.click(screen.getByRole('button', { name: 'Hoàn thành bước: Bước B' }));
    await waitFor(() => expect(data.update).toHaveBeenCalledWith({ id: 'task', data: expect.objectContaining({ status: 'done', completed: true, subtasks: [a, { ...b, completed: true, status: 'done' }] }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn thành: Việc có bước' }));
    await waitFor(() => expect(data.update).toHaveBeenLastCalledWith({ id: 'task', data: expect.objectContaining({ status: 'done', subtasks: [{ ...a, completed: true, status: 'done' }, { ...b, completed: true, status: 'done' }] }) }));
  });

  it('edits task details in place and keeps optional deadlines empty', async () => {
    data.tasks = [task('task', 'Việc chi tiết', '', { description: 'Mô tả cũ', category: 'Cá nhân' })]; page();
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết: Việc chi tiết' })); const dialog = screen.getByRole('dialog', { name: 'Chi tiết công việc' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sửa chi tiết' })); expect((within(dialog).getByLabelText('Hạn chót chi tiết') as HTMLInputElement).value).toBe('');
    fireEvent.change(within(dialog).getByLabelText('Tiêu đề chi tiết'), { target: { value: 'Tên mới' } }); fireEvent.change(within(dialog).getByLabelText('Mô tả chi tiết'), { target: { value: 'Mô tả mới' } }); fireEvent.change(within(dialog).getByLabelText('Ưu tiên chi tiết'), { target: { value: 'high' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(data.update).toHaveBeenCalledWith({ id: 'task', data: expect.objectContaining({ title: 'Tên mới', description: 'Mô tả mới', priority: 'high', dueDate: null }) }));
    expect(within(dialog).queryByLabelText('Tiêu đề chi tiết')).toBeNull();
  });

  it('does not offer undo when deletion failed', async () => {
    data.tasks = [task('task', 'Không xóa được', getLocalDateString())]; data.remove.mockResolvedValue(false); page();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa: Không xóa được' })); await waitFor(() => expect(data.remove).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Hoàn tác' })).toBeNull();
  });
});
