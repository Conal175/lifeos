import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JournalPage } from './Journal';
import { requestAiAction } from '../lib/ai';
import { readJournalDrafts } from '../utils/journal';

const state = vi.hoisted(() => ({ user: 'user', entries: [] as any[], loading: false, error: null as unknown, mutationError: null as unknown, calls: [] as unknown[][], add: vi.fn(), update: vi.fn(), remove: vi.fn(), refetch: vi.fn() }));
const base = [
  { id: 'open', userId: 'user', date: '2026-12-21', content: 'Đoạn công khai', mood: 3, attachments: [], locked: false },
  { id: 'locked', userId: 'user', date: '2026-12-20', content: 'Đoạn bí mật', mood: 3, attachments: [], locked: true },
];
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: state.user } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string, column?: string, days?: number) => { state.calls.push([table, column, days]); return { data: table === 'journal' ? state.entries : [], isLoading: table === 'journal' && state.loading, addRecord: state.add, updateRecord: state.update, deleteRecord: state.remove, error: table === 'journal' ? state.error : null, mutationError: table === 'journal' ? state.mutationError : null, isSaving: false, refetch: state.refetch }; } }));
vi.mock('../lib/ai', () => ({ requestAiAction: vi.fn() }));

beforeEach(() => { state.user = 'user'; state.entries = [...base]; state.loading = false; state.error = null; state.mutationError = null; state.calls = []; state.add.mockReset().mockResolvedValue(true); state.update.mockReset().mockResolvedValue(true); state.remove.mockReset().mockResolvedValue(true); state.refetch.mockReset(); vi.mocked(requestAiAction).mockReset(); window.localStorage.clear(); });
afterEach(() => { cleanup(); window.localStorage.clear(); });
const page = (path = '/journal') => render(<MemoryRouter initialEntries={[path]}><JournalPage /></MemoryRouter>);
const entry = (id: string) => document.querySelector(`[data-journal-entry="${id}"]`) as HTMLElement;
const openNew = () => { fireEvent.click(screen.getByRole('button', { name: 'Viết nhật ký' })); return screen.getByRole('dialog'); };
const content = () => screen.getByLabelText('Nội dung nhật ký') as HTMLTextAreaElement;
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Lưu & Đóng Nhật ký' }));

describe('Journal AI privacy', () => {
  it('locks new entries by default and only enables AI after explicit unlocking', () => {
    page(); openNew();
    expect((screen.getByRole('button', { name: 'Hỏi AI về đoạn đã chọn' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText('Theo dõi sức khỏe & quyền riêng tư'));
    fireEvent.click(screen.getByLabelText('Khóa nhật ký (không gửi AI)'));
    expect((screen.getByRole('button', { name: 'Hỏi AI về đoạn đã chọn' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('does not offer AI on locked entries and never fills an unlocked entry automatically', () => {
    page(); const locked = entry('locked'); const unlocked = entry('open');
    expect(within(locked).queryByRole('button', { name: 'Hỏi AI về đoạn' })).toBeNull();
    expect(within(locked).getByText('Đã khóa')).toBeTruthy();
    fireEvent.click(within(unlocked).getByRole('button', { name: 'Hỏi AI về đoạn' }));
    expect((screen.getByLabelText('Chỉ đoạn nhật ký bạn chọn') as HTMLTextAreaElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    expect(screen.getByRole('alert').textContent).toContain('Hãy chọn hoặc dán đoạn');
    expect(requestAiAction).not.toHaveBeenCalled();
  });
});

describe('Journal drafts and safety', () => {
  it('recovers a new draft after closing and remounting, and clears it only after saving', async () => {
    const first = page(); openNew(); fireEvent.change(content(), { target: { value: 'Bản nháp riêng' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đóng nhật ký' }));
    expect(screen.getByRole('alertdialog').textContent).toContain('thay đổi chưa lưu');
    fireEvent.click(screen.getByRole('button', { name: 'Đóng và giữ nháp' }));
    expect(readJournalDrafts('user').new.form.content).toBe('Bản nháp riêng'); first.unmount();
    page(); fireEvent.click(screen.getByRole('button', { name: 'Mở bản nháp mới' })); expect(content().value).toBe('Bản nháp riêng');
    save(); await waitFor(() => expect(state.add).toHaveBeenCalledWith(expect.objectContaining({ content: 'Bản nháp riêng', mood: null, locked: true })));
    expect(readJournalDrafts('user')).toEqual({}); expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps edit drafts separate by account and never overwrites the saved entry when discarded', () => {
    const first = page(); fireEvent.click(within(entry('locked')).getByRole('button', { name: 'Sửa bài viết' })); fireEvent.change(content(), { target: { value: 'Chỉnh sửa chưa lưu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đóng nhật ký' })); fireEvent.click(screen.getByRole('button', { name: 'Đóng và giữ nháp' })); first.unmount();
    state.user = 'other'; const second = page(); expect(screen.queryByText(/bản nháp trên thiết bị/i)).toBeNull(); second.unmount();
    state.user = 'user'; page(); fireEvent.click(within(entry('locked')).getByRole('button', { name: 'Sửa bài viết' })); expect(content().value).toBe('Chỉnh sửa chưa lưu');
    fireEvent.click(screen.getByRole('button', { name: 'Đóng nhật ký' })); fireEvent.click(screen.getByRole('button', { name: 'Bỏ thay đổi' }));
    expect(state.update).not.toHaveBeenCalled(); expect(readJournalDrafts('user')).toEqual({});
    fireEvent.click(within(entry('locked')).getByRole('button', { name: 'Sửa bài viết' })); expect(content().value).toBe('Đoạn bí mật');
  });

  it('retains the form and draft when a save fails, then clears them on retry', async () => {
    state.add.mockResolvedValueOnce(false); page(); openNew(); fireEvent.change(content(), { target: { value: 'Không mất khi lỗi' } }); save();
    expect(await screen.findByText(/Không thể lưu nhật ký/)).toBeTruthy(); expect(content().value).toBe('Không mất khi lỗi'); expect(readJournalDrafts('user').new.form.content).toBe('Không mất khi lỗi');
    save(); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull()); expect(readJournalDrafts('user')).toEqual({});
  });

  it('asks before deleting, preserves the entry on cancel or failure, and only clears after success', async () => {
    page(); fireEvent.click(within(entry('locked')).getByRole('button', { name: 'Xóa bài viết' })); expect(state.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' })); expect(state.remove).not.toHaveBeenCalled(); expect(entry('locked')).toBeTruthy();
    state.remove.mockResolvedValueOnce(false); fireEvent.click(within(entry('locked')).getByRole('button', { name: 'Xóa bài viết' })); fireEvent.click(screen.getByRole('button', { name: 'Xóa bài' }));
    expect(await screen.findByText(/Không thể xóa bài/)).toBeTruthy(); expect(entry('locked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bài' })); await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull()); expect(state.remove).toHaveBeenLastCalledWith('locked');
  });
});

describe('Journal history and reading', () => {
  it('queries all history and combines accent-insensitive search, date, mood and privacy filters', () => {
    state.entries = [...base, { id: 'old', userId: 'user', date: '2020-01-02', content: 'Cảm ơn cuộc sống', mood: null, attachments: [], locked: true }]; page();
    expect(state.calls.some(call => call[0] === 'journal' && call[1] === undefined && call[2] === undefined)).toBe(true);
    expect(entry('old')).toBeTruthy(); fireEvent.change(screen.getByLabelText('Tìm nhật ký'), { target: { value: 'cam on' } }); expect(entry('old')).toBeTruthy(); expect(entry('open')).toBeNull();
    fireEvent.change(screen.getByLabelText('Khoảng ngày'), { target: { value: 'custom' } }); fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2020-01-01' } }); fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2020-01-03' } });
    fireEvent.change(screen.getByLabelText('Tâm trạng'), { target: { value: 'none' } }); fireEvent.change(screen.getByLabelText('Quyền riêng tư'), { target: { value: 'locked' } }); expect(entry('old')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Quyền riêng tư'), { target: { value: 'open' } }); expect(screen.getByText('Không có kết quả phù hợp.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' })); expect(entry('open')).toBeTruthy();
  });

  it('opens an entry from a deep link and expands long content without losing it', () => {
    state.entries = [{ ...base[0], content: 'Dòng đầu. '.repeat(50) + 'Dòng cuối.' }]; page('/journal?entry=open');
    expect(content().value).toContain('Dòng cuối.'); fireEvent.click(screen.getByRole('button', { name: 'Đóng nhật ký' }));
    expect(entry('open').textContent).not.toContain('Dòng cuối.'); fireEvent.click(within(entry('open')).getByRole('button', { name: 'Đọc thêm' })); expect(entry('open').textContent).toContain('Dòng cuối.');
    fireEvent.click(within(entry('open')).getByRole('button', { name: 'Thu gọn' })); expect(entry('open').textContent).not.toContain('Dòng cuối.');
  });

  it('distinguishes an empty history from a filter with no results', () => {
    state.entries = []; page(); expect(screen.getByText(/Bạn chưa viết dòng nhật ký nào/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tìm nhật ký'), { target: { value: 'không có' } }); expect(screen.getByText('Không có kết quả phù hợp.')).toBeTruthy();
  });
});
