import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SelfDevelopment } from './SelfDevelopment';
import { requestAiAction } from '../lib/ai';
import { calendarDate, getDaysAgo, getLocalDateString } from '../utils/date';

const state = vi.hoisted(() => ({ habits: [] as any[], activities: [] as any[], goals: [] as any[], loading: false, habitError: null as unknown, activityError: null as unknown, goalError: null as unknown, add: vi.fn(), update: vi.fn(), remove: vi.fn(), refetch: vi.fn() }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'habits' ? state.habits : table === 'activities' ? state.activities : state.goals, isLoading: state.loading, addRecord: (record: any) => state.add(table, record), updateRecord: (record: any) => state.update(table, record), deleteRecord: (id: string) => state.remove(table, id), error: table === 'habits' ? state.habitError : table === 'activities' ? state.activityError : state.goalError, mutationError: null, isSaving: false, refetch: () => state.refetch(table) }) }));
vi.mock('../lib/ai', () => ({ requestAiAction: vi.fn() }));

const today = getLocalDateString(); const yesterday = calendarDate(getDaysAgo(1));
const habit = (id = 'h1', name = 'Đọc sách', completedDates: string[] = []): any => ({ id, userId: 'user', name, icon: '📖', color: '#3b82f6', frequency: 'daily', streak: 0, completedDates });
const activity = (id = 'a1', name = 'Đọc sách', logs: any[] = [], unit = 'trang'): any => ({ id, userId: 'user', name, icon: '📚', color: '#22c55e', unit, targetPerDay: 30, logs });
const goal = (id = 'g1', title = 'Đọc sách', milestones: any[] = []): any => ({ id, userId: 'user', title, category: 'Học tập', deadline: '2027-01-15', milestones });
const rows = (table: string): any[] => table === 'habits' ? state.habits : table === 'activities' ? state.activities : state.goals;
const setRows = (table: string, data: any[]) => { if (table === 'habits') state.habits = data; else if (table === 'activities') state.activities = data; else state.goals = data; };
const page = (path = '/self-development') => { window.history.replaceState({}, '', path); return render(<MemoryRouter initialEntries={[path]}><SelfDevelopment /></MemoryRouter>); };
const card = (key = 'doc sach') => document.querySelector(`[data-development-item="${key}"]`) as HTMLElement;
const goalCard = (id = 'g1') => document.querySelector(`[data-development-goal="${id}"]`) as HTMLElement;
const openDaily = () => { fireEvent.click(screen.getByRole('button', { name: 'Thêm theo dõi' })); return screen.getByRole('dialog'); };

beforeEach(() => {
  state.habits = []; state.activities = []; state.goals = []; state.loading = false; state.habitError = null; state.activityError = null; state.goalError = null;
  state.add.mockReset().mockImplementation(async (table: string, record: any) => { setRows(table, [...rows(table), { userId: 'user', ...record }]); return true; });
  state.update.mockReset().mockImplementation(async (table: string, payload: any) => { setRows(table, rows(table).map(item => item.id === payload.id ? { ...item, ...payload.data } : item)); return true; });
  state.remove.mockReset().mockImplementation(async (table: string, id: string) => { setRows(table, rows(table).filter(item => item.id !== id)); return true; });
  state.refetch.mockReset().mockImplementation(async (table: string) => ({ data: rows(table), error: null })); vi.mocked(requestAiAction).mockReset();
});
afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); });

describe('unified self-development navigation', () => {
  it('shows a single daily section and keeps legacy habit/activity links as filters', () => {
    state.habits = [habit('h1', 'Đọc sách')]; state.activities = [activity('a1', 'Chạy bộ')]; page();
    expect(screen.getByRole('button', { name: 'Thói quen & hoạt động' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Thêm theo dõi' })).toBeTruthy(); expect(screen.queryByRole('button', { name: 'Tạo thói quen' })).toBeNull(); expect(screen.queryByRole('button', { name: 'Tạo hoạt động' })).toBeNull();
    expect(card('doc sach')).toBeTruthy(); expect(card('chay bo')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mục tiêu' })); expect(screen.getByRole('button', { name: 'Tạo mục tiêu' })).toBeTruthy(); expect(window.location.search).toBe('?tab=goals');
    fireEvent.click(screen.getByRole('button', { name: 'Thói quen & hoạt động' })); expect(screen.getByRole('button', { name: 'Thêm theo dõi' })).toBeTruthy();
    cleanup(); page('/self-development?tab=activities'); expect(screen.getByRole('button', { name: 'Ghi số liệu' }).getAttribute('aria-pressed')).toBe('true'); expect(card('chay bo')).toBeTruthy(); expect(card('doc sach')).toBeNull();
    cleanup(); page('/self-development?tab=habits'); expect(screen.getByRole('button', { name: 'Đánh dấu' }).getAttribute('aria-pressed')).toBe('true'); expect(card('doc sach')).toBeTruthy(); expect(card('chay bo')).toBeNull();
    cleanup(); page('/self-development?tab=goals'); expect(screen.getByRole('button', { name: 'Tạo mục tiêu' })).toBeTruthy();
  });

  it('groups duplicate names into one card and counts each day only once', () => {
    state.habits = [habit('h1', 'Đọc sách', [yesterday, today]), habit('h2', 'doc sach', [today])]; state.activities = [activity('a1', 'Đọc sách', [{ date: today, value: 20 }]), activity('a2', 'ĐỌC SÁCH', [{ date: today, value: 25 }])]; state.goals = [goal()]; page();
    expect(document.querySelectorAll('[data-development-item]')).toHaveLength(1); const item = card(); expect(within(item).getByText('Đã gộp 4 bản ghi cũ · Lịch sử được giữ')).toBeTruthy(); expect(within(item).getByText('2 ngày đã thực hiện')).toBeTruthy(); expect(within(item).getByText('2 ngày liên tiếp')).toBeTruthy(); expect(within(item).getByText('25 trang')).toBeTruthy();
    const summary = screen.getByLabelText('Tổng quan phát triển bản thân'); expect(summary.textContent).toContain('1/1'); expect(summary.textContent).not.toContain('4/4');
    expect(within(item).getByRole('button', { name: 'Đọc sách' })).toBeTruthy();
  });

  it('filters by search and status without losing grouped items', () => {
    state.habits = [habit('h1', 'Đọc sách'), habit('h2', 'Thiền', [today])]; state.activities = [activity('a1', 'Đọc sách', [{ date: today, value: 10 }])]; page();
    fireEvent.change(screen.getByLabelText('Tìm theo dõi'), { target: { value: 'doc sach' } }); expect(card('doc sach')).toBeTruthy(); expect(card('thien')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Đã thực hiện' })); expect(card('doc sach')).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Chưa ghi hôm nay' })); expect(screen.getByText('Không có mục phù hợp.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' })); expect(card('doc sach')).toBeTruthy(); expect(card('thien')).toBeTruthy();
  });
});

describe('daily tracking creation and editing', () => {
  it('uses one form and does not auto-create presets, then saves a metric item', async () => {
    page(); const dialog = openDaily(); expect(within(dialog).getByRole('heading', { name: 'Thêm theo dõi' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '📚 Đọc sách' })); expect(state.add).not.toHaveBeenCalled(); expect((within(dialog).getByLabelText('Tên theo dõi') as HTMLInputElement).value).toBe('Đọc sách'); expect((within(dialog).getByLabelText('Ghi số liệu') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu theo dõi' })); await waitFor(() => expect(state.add).toHaveBeenCalledWith('activities', expect.objectContaining({ name: 'Đọc sách', unit: 'trang', targetPerDay: 30, logs: [] })));
    expect(state.add).toHaveBeenCalledTimes(1); expect(screen.queryByRole('dialog')).toBeNull(); expect(card()).toBeTruthy();
  });

  it('opens an existing preset instead of creating a duplicate and can add a missing tracking mode', async () => {
    state.activities = [activity('a1', 'Đọc sách', [{ date: yesterday, value: 10 }])]; page(); let dialog = openDaily(); fireEvent.click(within(dialog).getByRole('button', { name: '📚 Đọc sách' }));
    expect(screen.getByRole('dialog', { name: 'Sửa theo dõi' })).toBeTruthy(); expect(state.add).not.toHaveBeenCalled(); expect(screen.getByText(/Mục này đã có/)).toBeTruthy();
    dialog = screen.getByRole('dialog'); fireEvent.click(within(dialog).getByLabelText('Đánh dấu hoàn thành')); fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(state.add).toHaveBeenCalledWith('habits', expect.objectContaining({ name: 'Đọc sách', completedDates: [] })));
    expect(state.activities[0].logs).toEqual([{ date: yesterday, value: 10 }]); expect(document.querySelectorAll('[data-development-item]')).toHaveLength(1);
  });

  it('prevents typed duplicate names and allows an explicit rename to merge two groups without deleting history', async () => {
    state.habits = [habit('h1', 'Đọc sách', [yesterday])]; state.activities = [activity('a1', 'Đọc sách', [{ date: today, value: 10 }])]; page(); let dialog = openDaily(); fireEvent.change(within(dialog).getByLabelText('Tên theo dõi'), { target: { value: 'DOC SACH' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu theo dõi' }));
    expect(await screen.findByText(/Mục cùng tên đã có/)).toBeTruthy(); expect(state.add).not.toHaveBeenCalled(); expect(screen.getByRole('dialog', { name: 'Sửa theo dõi' })).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Đóng hộp thoại' }));
    state.activities.push(activity('a2', 'Đọc mỗi ngày', [{ date: yesterday, value: 5 }])); cleanup(); page(); fireEvent.click(screen.getByRole('button', { name: 'Sửa: Đọc mỗi ngày' })); dialog = screen.getByRole('dialog'); fireEvent.change(within(dialog).getByLabelText('Tên theo dõi'), { target: { value: 'Đọc sách' } }); expect(within(dialog).getByText(/khi lưu, các mục sẽ được gộp/i)).toBeTruthy(); fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(state.update).toHaveBeenCalledWith('activities', { id: 'a2', data: expect.objectContaining({ name: 'Đọc sách' }) })); expect(state.remove).not.toHaveBeenCalled(); expect(state.activities.find(item => item.id === 'a2').logs).toEqual([{ date: yesterday, value: 5 }]);
  });
});

describe('daily tracking and goals', () => {
  it('synchronizes numeric logs for duplicate records and marks linked habits without deleting other dates', async () => {
    state.habits = [habit('h1', 'Đọc sách', [yesterday])]; state.activities = [activity('a1', 'Đọc sách', [{ date: yesterday, value: 10 }, { date: today, value: 15, note: 'Cũ' }]), activity('a2', 'DOC SACH', [{ date: today, value: 20 }])]; page();
    fireEvent.click(within(card()).getByRole('button', { name: 'Sửa số liệu: Đọc sách (trang)' })); const dialog = screen.getByRole('dialog'); expect((within(dialog).getByLabelText('Giá trị (trang)') as HTMLInputElement).value).toBe('20'); expect((within(dialog).getByLabelText('Ghi chú (tùy chọn)') as HTMLInputElement).value).toBe('Cũ');
    fireEvent.change(within(dialog).getByLabelText('Giá trị (trang)'), { target: { value: '25' } }); fireEvent.change(within(dialog).getByLabelText('Ghi chú (tùy chọn)'), { target: { value: 'Mới' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu ghi nhận' }));
    await waitFor(() => expect(state.update).toHaveBeenCalledWith('habits', { id: 'h1', data: { completedDates: [yesterday, today] } }));
    expect(state.activities[0].logs).toEqual([{ date: yesterday, value: 10 }, { date: today, value: 25, note: 'Mới' }]); expect(state.activities[1].logs).toEqual([{ date: today, value: 25, note: 'Mới' }]);
  });

  it('refreshes the latest metric history before saving so a concurrent day is not lost', async () => {
    state.activities = [activity('a1', 'Đọc sách', [{ date: today, value: 10 }])]; page(); fireEvent.click(within(card()).getByRole('button', { name: 'Sửa số liệu: Đọc sách (trang)' })); const dialog = screen.getByRole('dialog'); state.activities = [activity('a1', 'Đọc sách', [{ date: yesterday, value: 5 }, { date: today, value: 10 }])]; fireEvent.change(within(dialog).getByLabelText('Giá trị (trang)'), { target: { value: '15' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu ghi nhận' }));
    await waitFor(() => expect(state.activities[0].logs).toEqual([{ date: yesterday, value: 5 }, { date: today, value: 15 }]));
  });

  it('clears a metric date explicitly without clearing a separately checked habit', async () => {
    state.habits = [habit('h1', 'Đọc sách', [today])]; state.activities = [activity('a1', 'Đọc sách', [{ date: today, value: 10 }])]; page(); fireEvent.click(within(card()).getByRole('button', { name: 'Sửa số liệu: Đọc sách (trang)' })); const dialog = screen.getByRole('dialog'); fireEvent.change(within(dialog).getByLabelText('Giá trị (trang)'), { target: { value: '0' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu ghi nhận' }));
    await waitFor(() => expect(state.activities[0].logs).toEqual([])); expect(state.habits[0].completedDates).toEqual([today]); expect(within(card()).getByText('Đã thực hiện hôm nay')).toBeTruthy();
  });

  it('asks before deleting all legacy records and keeps the group on cancel or failure', async () => {
    state.habits = [habit('h1', 'Đọc sách', [today])]; state.activities = [activity('a1', 'Đọc sách', [{ date: today, value: 10 }])]; page(); fireEvent.click(within(card()).getByRole('button', { name: 'Xóa: Đọc sách' })); expect(state.remove).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Hủy' })); expect(card()).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: 'Xóa: Đọc sách' })); state.remove.mockResolvedValueOnce(false); fireEvent.click(screen.getByRole('button', { name: 'Xóa mục' })); expect(await screen.findByText(/Không thể xóa toàn bộ mục/)).toBeTruthy(); expect(card()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa mục' })); await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull()); expect(state.remove).toHaveBeenCalledWith('habits', 'h1'); expect(state.remove).toHaveBeenCalledWith('activities', 'a1'); expect(card()).toBeNull();
  });

  it('does not retry an already deleted legacy record after a partial deletion failure', async () => {
    state.habits = [habit('h1', 'Đọc sách')]; state.activities = [activity('a1', 'Đọc sách')]; page(); fireEvent.click(within(card()).getByRole('button', { name: 'Xóa: Đọc sách' })); state.remove.mockImplementationOnce(async (table: string, id: string) => { setRows(table, rows(table).filter(item => item.id !== id)); return true; }).mockResolvedValueOnce(false); fireEvent.click(screen.getByRole('button', { name: 'Xóa mục' })); expect(await screen.findByText(/Không thể xóa toàn bộ mục/)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Xóa mục' })); await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull()); expect(state.remove.mock.calls.filter(call => call[0] === 'habits')).toHaveLength(1); expect(state.remove.mock.calls.filter(call => call[0] === 'activities')).toHaveLength(2);
  });

  it('keeps goal milestones and links a matching daily item without mixing their data', async () => {
    state.habits = [habit('h1', 'Đọc sách')]; state.goals = [goal('g1', 'Đọc sách', [{ id: 'm1', title: 'Đọc 30 trang', completed: true }])]; page('/self-development?tab=goals'); const item = goalCard(); expect(within(item).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100'); expect(within(item).getByText('Hạn: 15/01/2027')).toBeTruthy(); expect(within(item).getByRole('button', { name: 'Đọc sách' })).toBeTruthy();
    fireEvent.click(within(item).getByRole('button', { name: 'Sửa mục tiêu: Đọc sách' })); const dialog = screen.getByRole('dialog'); fireEvent.change(within(dialog).getByLabelText('Các cột mốc'), { target: { value: 'ĐỌC 30 TRANG\nĐọc 60 trang' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Cập nhật mục tiêu' }));
    await waitFor(() => expect(state.update).toHaveBeenCalledWith('goals', { id: 'g1', data: expect.objectContaining({ milestones: [{ id: 'm1', title: 'ĐỌC 30 TRANG', completed: true }, { id: expect.any(String), title: 'Đọc 60 trang', completed: false }] }) }));
    fireEvent.click(within(goalCard()).getByRole('button', { name: 'Đọc sách' })); expect(screen.getByRole('button', { name: 'Thói quen & hoạt động' }).getAttribute('aria-pressed')).toBe('true'); expect(card()).toBeTruthy();
  });

  it('opens a duplicate goal without losing newly entered milestones', async () => {
    state.goals = [goal('g1', 'Đọc sách', [{ id: 'm1', title: 'Đọc 30 trang', completed: true }])]; page('/self-development?tab=goals'); fireEvent.click(screen.getByRole('button', { name: 'Tạo mục tiêu' })); let dialog = screen.getByRole('dialog'); fireEvent.change(within(dialog).getByLabelText('Tên mục tiêu'), { target: { value: 'doc sach' } }); fireEvent.change(within(dialog).getByLabelText('Các cột mốc'), { target: { value: 'Đọc 60 trang' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mục tiêu' }));
    expect(await screen.findByText(/các cột mốc mới đã được thêm vào biểu mẫu/)).toBeTruthy(); dialog = screen.getByRole('dialog'); expect((within(dialog).getByLabelText('Các cột mốc') as HTMLTextAreaElement).value).toBe('Đọc 30 trang\nĐọc 60 trang'); expect(state.add).not.toHaveBeenCalled();
  });

  it('offers daily tracking from a goal and keeps goals distinct', () => {
    state.goals = [goal('g1', 'Học tiếng Anh')]; page('/self-development?tab=goals'); fireEvent.click(within(goalCard()).getByRole('button', { name: 'Tạo theo dõi hằng ngày' })); const dialog = screen.getByRole('dialog'); expect((within(dialog).getByLabelText('Tên theo dõi') as HTMLInputElement).value).toBe('Học tiếng Anh'); expect(state.add).not.toHaveBeenCalled();
  });
});

describe('self-development AI and errors', () => {
  it('sends one grouped AI option and skips suggestions already tracked as activities', async () => {
    state.habits = [habit('h1', 'Đọc sách')]; state.activities = [activity('a1', 'Đọc sách'), activity('a2', 'Thiền')]; vi.mocked(requestAiAction).mockResolvedValue({ habits: [{ name: 'Thiền', frequency: 'daily' }, { name: 'Đọc sách', frequency: 'daily' }, { name: 'Đi bộ', frequency: 'weekly' }] }); page();
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi AI' })); fireEvent.click(screen.getByRole('button', { name: 'Thói quen & kế hoạch tuần' })); expect(screen.getAllByText('Theo dõi: Đọc sách')).toHaveLength(1); expect(screen.getByText('Theo dõi: Thiền')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Nội dung bạn muốn gửi'), { target: { value: 'Gợi ý cho tuần này' } }); fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Xác nhận & lưu/ })).toBeTruthy()); fireEvent.click(screen.getByRole('button', { name: /Xác nhận & lưu/ })); await waitFor(() => expect(state.add).toHaveBeenCalledTimes(1)); expect(state.add).toHaveBeenCalledWith('habits', expect.objectContaining({ name: 'Đi bộ', frequency: 'weekly' })); expect(screen.getByText(/bỏ qua 2 mục đã có/)).toBeTruthy();
  });

  it('shows independent data errors and retries only the failed table', () => {
    state.habitError = new Error('Không tải được thói quen'); page(); expect(screen.getByRole('alert').textContent).toContain('Không tải được thói quen'); fireEvent.click(screen.getByRole('button', { name: 'Thử lại' })); expect(state.refetch).toHaveBeenCalledWith('habits'); expect(state.refetch).not.toHaveBeenCalledWith('activities');
  });
});
