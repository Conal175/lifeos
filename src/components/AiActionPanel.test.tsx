import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiActionPanel } from './AiActionPanel';
import { requestAiAction } from '../lib/ai';
import type { Event } from '../types';

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user', settings: { ai: { model: 'default' } } } }) }));
vi.mock('../lib/ai', () => ({ requestAiAction: vi.fn() }));

beforeEach(() => vi.mocked(requestAiAction).mockReset());
afterEach(cleanup);

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Hỏi AI' }));

describe('AI action panel', () => {
  it('sends only a selected note and requires item selection plus confirmation before saving', async () => {
    vi.mocked(requestAiAction).mockResolvedValue({ summary: 'Tóm tắt', tasks: [{ title: 'Việc A' }, { title: 'Việc B' }] });
    const apply = vi.fn().mockResolvedValue('Đã lưu 1 công việc.');
    render(<AiActionPanel actions={['note_tasks']} options={[{ id: 'a', label: 'Ghi chú A', value: 'Nội dung A', text: 'Nội dung A' }, { id: 'b', label: 'Ghi chú B', value: 'Nội dung B', text: 'Nội dung B' }]} onApply={apply} />);
    expect(requestAiAction).not.toHaveBeenCalled();
    open();
    fireEvent.click(screen.getByLabelText('Ghi chú A'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    await waitFor(() => expect(requestAiAction).toHaveBeenCalledOnce());
    expect(vi.mocked(requestAiAction).mock.calls[0][0]).toEqual({ action: 'note_tasks', text: 'Nội dung A' });
    expect(JSON.stringify(vi.mocked(requestAiAction).mock.calls[0][0])).not.toContain('Nội dung B');
    expect(apply).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Xác nhận & lưu' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByLabelText('Tôi đã xem trước và xác nhận các mục đã chọn.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ chọn tất cả' }));
    expect((screen.getByRole('button', { name: 'Xác nhận & lưu' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Chọn công việc 1'));
    fireEvent.change(screen.getByLabelText('Tiêu đề công việc 1'), { target: { value: 'Việc đã sửa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận & lưu' }));
    await waitFor(() => expect(apply).toHaveBeenCalledOnce());
    expect(apply.mock.calls[0][0]).toMatchObject({ action: 'note_tasks', sourceId: 'a', tasks: [{ title: 'Việc đã sửa' }] });
    expect(apply.mock.calls[0][0].tasks).toHaveLength(1);
  });

  it('does not send a locked journal and requires an explicit dashboard scope', async () => {
    const { unmount } = render(<AiActionPanel actions={['journal_reflect']} locked />);
    expect((screen.getByRole('button', { name: 'Hỏi AI' }) as HTMLButtonElement).disabled).toBe(true);
    expect(requestAiAction).not.toHaveBeenCalled();
    unmount();
    vi.mocked(requestAiAction).mockResolvedValue({ summary: 'Hôm nay' });
    render(<AiActionPanel actions={['dashboard_summary']} options={[{ id: 'tasks', label: 'Công việc hôm nay', value: '2 việc' }, { id: 'finance', label: 'Tài chính', value: '100 ₫' }]} />);
    open(); fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    expect(screen.getByRole('alert').textContent).toContain('ít nhất một phạm vi');
    expect(requestAiAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('Công việc hôm nay'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    await waitFor(() => expect(requestAiAction).toHaveBeenCalledOnce());
    expect(vi.mocked(requestAiAction).mock.calls[0][0].data).toEqual([{ label: 'Công việc hôm nay', value: '2 việc' }]);
  });

  it('filters conflicting AI slots and provides locally calculated alternatives', async () => {
    vi.mocked(requestAiAction).mockResolvedValue({ slots: [{ title: 'Trùng', date: '2026-12-21', start: '09:30', end: '10:30' }] });
    const event: Event = { id: 'busy', userId: 'user', title: 'Họp', description: '', startDate: '2026-12-21T09:00', endDate: '2026-12-21T10:00', color: '#000' };
    render(<AiActionPanel actions={['calendar_suggest']} calendar={{ events: [event], tasks: [] }} />);
    open(); fireEvent.change(screen.getByLabelText('Ngày'), { target: { value: '2026-12-21' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('loại khung giờ trùng'));
    expect((screen.getByLabelText('Tên sự kiện 1') as HTMLInputElement).value).toBe('Thời gian tập trung');
    expect(screen.queryByDisplayValue('Trùng')).toBeNull();
  });
});
