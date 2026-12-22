import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Notes } from './Notes';
import { requestAiAction } from '../lib/ai';

const addTask = vi.fn();
const refetchTasks = vi.fn();
const note = { id: 'note-1', title: 'Ghi chú đã chọn', content: 'Nội dung riêng', color: '#fff', pinned: false, updatedAt: '2026-12-21T00:00:00Z' };
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'notes' ? [note] : [], isLoading: false, addRecord: table === 'tasks' ? addTask : vi.fn(), updateRecord: vi.fn(), deleteRecord: vi.fn(), error: null, mutationError: null, isSaving: false, refetch: table === 'tasks' ? refetchTasks : vi.fn() }) }));
vi.mock('../lib/ai', () => ({ requestAiAction: vi.fn() }));

beforeEach(() => { addTask.mockReset(); refetchTasks.mockReset(); refetchTasks.mockResolvedValue({ data: [] }); vi.mocked(requestAiAction).mockReset(); });
afterEach(cleanup);

describe('Notes AI workflow', () => {
  it('previews selected work, saves only confirmed tasks and skips existing titles', async () => {
    vi.mocked(requestAiAction).mockResolvedValue({ tasks: [{ title: 'Việc mới', steps: ['Bước 1'] }, { title: 'Đã có' }] });
    addTask.mockResolvedValue(true);
    refetchTasks.mockResolvedValue({ data: [{ id: 'existing', title: 'Đã có' }] });
    render(<Notes />);
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi AI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý công việc' }));
    fireEvent.click(screen.getByLabelText('Ghi chú đã chọn'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    await waitFor(() => expect(requestAiAction).toHaveBeenCalledOnce());
    expect(vi.mocked(requestAiAction).mock.calls[0][0]).toEqual({ action: 'note_tasks', text: 'Nội dung riêng' });
    expect(addTask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Chọn tất cả' }));
    fireEvent.click(screen.getByLabelText('Tôi đã xem trước và xác nhận các mục đã chọn.'));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận & lưu' }));
    await waitFor(() => expect(addTask).toHaveBeenCalledOnce());
    expect(addTask.mock.calls[0][0]).toMatchObject({ title: 'Việc mới', description: 'Từ ghi chú: Ghi chú đã chọn', subtasks: [{ title: 'Bước 1', status: 'todo' }] });
    expect(addTask.mock.calls[0][0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByRole('status').textContent).toContain('bỏ qua 1 công việc đã có');
  });
});
