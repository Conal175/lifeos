import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Tasks } from './Tasks';
import { calendarDate, getDaysAgo, getLocalDateString } from '../utils/date';

const data = vi.hoisted(() => ({ tasks: [] as any[], add: vi.fn(), update: vi.fn(), refetch: vi.fn() }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'tasks' ? data.tasks : [], isLoading: false, addRecord: data.add, updateRecord: data.update, deleteRecord: vi.fn(), error: null, mutationError: null, isSaving: false, refetch: data.refetch }) }));

const task = (id: string, title: string, dueDate: string, extra = {}) => ({ id, title, dueDate, priority: 'medium', status: 'todo', completed: false, subtasks: [], description: '', category: 'Công việc', ...extra });
function mobile(value: boolean) { Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockImplementation(() => ({ matches: value, addEventListener: vi.fn(), removeEventListener: vi.fn() })) }); }
function page(path = '/tasks') { return render(<MemoryRouter initialEntries={[path]}><Tasks /></MemoryRouter>); }

beforeEach(() => { data.tasks = []; data.add.mockReset(); data.add.mockResolvedValue(true); data.update.mockReset(); data.update.mockResolvedValue(true); data.refetch.mockReset(); mobile(false); });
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
});
