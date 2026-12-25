import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WeeklyReview } from './WeeklyReview';
import { formatWeekLabel, weekRangeFor } from '../lib/weekly';
import type { Task, Transaction } from '../types';

const harness = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  addRecord: vi.fn(),
  updateRecord: vi.fn(),
  refetch: vi.fn(),
  reset(tables: Record<string, unknown[]>) {
    this.tables = tables;
    this.addRecord.mockReset().mockResolvedValue(true);
    this.updateRecord.mockReset().mockResolvedValue(true);
    this.refetch.mockReset().mockResolvedValue({});
  },
}));

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1', settings: {} } }) }));
vi.mock('../hooks/useData', () => ({
  useTableData: (table: string) => ({
    data: harness.tables[table] ?? [],
    isLoading: false,
    error: undefined,
    refetch: harness.refetch,
    mutationError: undefined,
    isSaving: false,
    addRecord: harness.addRecord,
    updateRecord: harness.updateRecord,
    deleteRecord: vi.fn(),
  }),
}));
vi.mock('../lib/ai', () => ({ sendAiMessage: vi.fn() }));

import { sendAiMessage } from '../lib/ai';

const NOW = new Date();
const RANGE = weekRangeFor(NOW);

function doneTask(): Task {
  return { id: 't1', userId: 'user-1', title: 'Việc kín cần bảo mật', description: '', priority: 'high', status: 'done', completed: true, subtasks: [], dueDate: '', createdAt: `${RANGE.start}T01:00:00Z`, completedAt: `${RANGE.start}T08:00:00Z`, category: 'Công việc' };
}
function openTask(): Task {
  return { id: 't2', userId: 'user-1', title: 'Việc chưa làm', description: '', priority: 'medium', status: 'todo', completed: false, subtasks: [], dueDate: `${RANGE.start}`, createdAt: '2026-01-01', category: 'Công việc' };
}
function expense(): Transaction {
  return { id: 'x1', userId: 'user-1', type: 'expense', amount: 50_000, category: 'Ăn uống', description: '', tags: [], date: RANGE.start };
}

function seedFullWeek() {
  harness.reset({
    tasks: [doneTask(), openTask()],
    transactions: [expense()],
    journal: [],
    habits: [],
    activities: [],
    events: [],
    weekly_reviews: [],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  seedFullWeek();
  vi.mocked(sendAiMessage).mockResolvedValue('## Điểm sáng\n- **Hoàn thành**1 việc');
});
afterEach(cleanup);

describe('WeeklyReview', () => {
  it('renders the week label and aggregated stats without leaking row titles', () => {
    render(<WeeklyReview />);
    expect(screen.getByRole('heading', { name: /Đánh giá tuần/ })).toBeTruthy();
    expect(screen.getByText(formatWeekLabel(RANGE))).toBeTruthy();
    expect(screen.getByText('Việc hoàn thành')).toBeTruthy();
    expect(screen.getByText('50.000 ₫')).toBeTruthy();
    expect(screen.getByText(/Quá hạn 1/)).toBeTruthy();
    expect(screen.queryByText('Việc kín cần bảo mật')).toBeNull();
  });

  it('generates a digest from numbers only and saves it for the week', async () => {
    render(<WeeklyReview />);
    fireEvent.click(screen.getByRole('button', { name: /Tạo bản tổng kết bằng AI/ }));
    await waitFor(() => expect(sendAiMessage).toHaveBeenCalledTimes(1));
    const [messages, , options] = vi.mocked(sendAiMessage).mock.calls[0];
    expect(messages[0].content).toContain('ĐÁNH GIÁ TUẦN');
    expect(messages[0].content).toContain('"tasksDone":1');
    expect(messages[0].content).not.toContain('Việc kín cần bảo mật');
    expect(options).toEqual({ operations: false });
    await waitFor(() => expect(harness.addRecord).toHaveBeenCalledTimes(1));
    expect(harness.addRecord.mock.calls[0][0]).toMatchObject({ weekStart: RANGE.start, weekEnd: RANGE.end, digest: expect.stringContaining('Điểm sáng') });
    expect(await screen.findByText('Hoàn thành')).toBeTruthy();
  });

  it('shows a saved digest for the week without calling the AI', () => {
    harness.reset({
      tasks: [], transactions: [], journal: [], habits: [], activities: [], events: [],
      weekly_reviews: [{ id: 'r1', userId: 'user-1', weekStart: RANGE.start, weekEnd: RANGE.end, stats: {}, digest: 'Bản tổng kết đã lưu' }],
    });
    render(<WeeklyReview />);
    expect(screen.getByText('Bản tổng kết đã lưu')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Tạo lại/ })).toBeTruthy();
    expect(sendAiMessage).not.toHaveBeenCalled();
  });

  it('disables generation for an empty week with a clear hint', () => {
    harness.reset({ tasks: [], transactions: [], journal: [], habits: [], activities: [], events: [], weekly_reviews: [] });
    render(<WeeklyReview />);
    expect(screen.getByText(/Chưa có dữ liệu trong tuần này/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Tạo bản tổng kết bằng AI/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('surfaces AI failures with a retry that can succeed', async () => {
    vi.mocked(sendAiMessage).mockRejectedValueOnce(new Error('Máy chủ AI bận (Mã: AI_UNAVAILABLE)'));
    vi.mocked(sendAiMessage).mockResolvedValueOnce('## Điểm sáng\n- Đã thử lại thành công');
    render(<WeeklyReview />);
    fireEvent.click(screen.getByRole('button', { name: /Tạo bản tổng kết bằng AI/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('AI_UNAVAILABLE');
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Đã thử lại thành công')).toBeTruthy();
    expect(sendAiMessage).toHaveBeenCalledTimes(2);
  });

  it('navigates to the previous week and back', () => {
    render(<WeeklyReview />);
    const previous = weekRangeFor(NOW, -1);
    fireEvent.click(screen.getByRole('button', { name: 'Tuần trước' }));
    expect(screen.getByText(formatWeekLabel(previous))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Về tuần này' }));
    expect(screen.getByText(formatWeekLabel(RANGE))).toBeTruthy();
  });
});
