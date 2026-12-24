import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiOperationsPanel } from './AiOperationsPanel';
import type { AiOperation } from '../../shared/ai-operations';
import type { User } from '../types';

const db = vi.hoisted(() => ({ rows: {} as Record<string, any[]>, fetch: vi.fn(), insert: vi.fn(), update: vi.fn(), remove: vi.fn(), session: vi.fn(), profile: vi.fn() }));
vi.mock('../lib/supabase', () => ({ fetchAiOperationRows: db.fetch, fetchUserProfile: db.profile, insertData: db.insert, updateData: db.update, deleteData: db.remove, getSession: db.session, applySavingsMovement: vi.fn(), recordDebtPayment: vi.fn(), deleteSavingsGoalRecord: vi.fn(), deleteDebtRecord: vi.fn() }));
const baseUser = { id: 'user-1', name: 'Lan', email: 'lan@example.test', avatar: 0, notifications: { email: true, push: true, reminders: true }, settings: { theme: 'light', language: 'vi', currency: 'VND', fiscalYearStart: 1 } } as User;
const day = '2026-12-21';
function page(operations: AiOperation[], user = baseUser) { db.profile.mockResolvedValue({ id: user.id, settings: user.settings }); const dismiss = vi.fn(); const applied = vi.fn(); const outcomes = vi.fn(); const update = vi.fn().mockResolvedValue(true); render(<MemoryRouter><AiOperationsPanel operations={operations} user={user} updateUser={update} onDismiss={dismiss} onApplied={applied} onOutcomes={outcomes} /></MemoryRouter>); return { dismiss, applied, outcomes, update }; }
const save = () => screen.getByRole('button', { name: /Xác nhận & lưu/ }) as HTMLButtonElement;

beforeEach(() => { vi.resetAllMocks(); db.rows = {}; db.fetch.mockImplementation(async (table: string) => JSON.parse(JSON.stringify(db.rows[table] || []))); db.insert.mockImplementation(async (table: string, row: any) => { (db.rows[table] ||= []).push(row); }); db.update.mockResolvedValue(undefined); db.remove.mockResolvedValue(true); db.session.mockResolvedValue({ access_token: 'token', user: { id: 'user-1' } }); });
afterEach(cleanup);

describe('AI operation preview', () => {
  it('lets users edit and deselect before saving tasks and linked events, without writing on preview', async () => {
    const { applied, outcomes } = page([{ type: 'task.create', title: 'Soạn báo cáo', steps: ['Thu thập'], dueDate: day }, { type: 'event.create', title: 'Viết báo cáo', taskRef: 'Soạn báo cáo', date: day, start: '09:00', end: '10:00' }, { type: 'goal.create', title: 'Mục tiêu bỏ chọn' }]);
    await waitFor(() => expect(save().disabled).toBe(false)); expect(db.insert).not.toHaveBeenCalled(); expect(screen.getByRole('heading', { name: 'Công việc' })).toBeTruthy(); expect(screen.getByRole('heading', { name: 'Lịch & sự kiện' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tiêu đề 1'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Tiêu đề 1'), { target: { value: 'Báo cáo cuối' } });
    expect((screen.getByLabelText('Liên kết công việc (tên hoặc ID) 2') as HTMLInputElement).value).toBe('Báo cáo cuối');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn thao tác 3' }));
    await waitFor(() => expect(save().disabled).toBe(false)); fireEvent.click(save());
    expect(await screen.findByText(/Đã lưu 2 thao tác/)).toBeTruthy();
    expect(db.insert).toHaveBeenCalledTimes(2); expect(db.rows.tasks[0].title).toBe('Báo cáo cuối'); expect(db.rows.events[0].taskId).toBe(db.rows.tasks[0].id); expect(db.rows.notes).toBeUndefined(); expect(screen.getByRole('link', { name: 'Mở Công việc' }).getAttribute('href')).toBe('/tasks'); expect(screen.getByRole('link', { name: 'Mở Lịch' }).getAttribute('href')).toBe('/calendar');
    expect(applied).toHaveBeenCalledWith([{ type: 'task.create', title: 'Báo cáo cuối', steps: ['Thu thập'], dueDate: day }, { type: 'event.create', title: 'Viết báo cáo', taskRef: 'Báo cáo cuối', date: day, start: '09:00', end: '10:00' }]); expect(outcomes).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ status: 'saved' }), expect.objectContaining({ status: 'saved' })]));
  });

  it('links habit and activity operations to the same unified daily section', async () => {
    page([{ type: 'habit.create', name: 'Dậy sớm' }, { type: 'activity.create', name: 'Chạy bộ', unit: 'km', targetPerDay: 5 }]);
    await waitFor(() => expect(save().disabled).toBe(false)); fireEvent.click(save());
    expect(await screen.findByText(/Đã lưu 2 thao tác/)).toBeTruthy();
    const links = screen.getAllByRole('link', { name: 'Mở theo dõi hằng ngày' }); expect(links).toHaveLength(2); expect(links.every(link => link.getAttribute('href') === '/self-development?tab=daily')).toBe(true);
  });

  it('shows retired Notes as unsupported and does not fetch or write them', async () => {
    page([{ type: 'note.create', title: 'Ghi chú cũ' }]);
    await waitFor(() => expect(screen.queryByText(/Đang kiểm tra dữ liệu/)).toBeNull());
    expect(screen.getByText('Thao tác không được hỗ trợ.')).toBeTruthy(); expect(save().disabled).toBe(true); expect(db.fetch).not.toHaveBeenCalledWith('notes', 'user-1'); expect(db.insert).not.toHaveBeenCalled();
  });

  it('requires selection and separate acknowledgment for a sensitive operation and resets acknowledgment after edits', async () => {
    const user = { ...baseUser, settings: { ...baseUser.settings, aiWriteAccess: { finance: true } } };
    page([{ type: 'transaction.create', kind: 'expense', amount: 120000, category: 'Ăn', date: day }], user);
    await waitFor(() => expect(screen.queryByText(/Đang kiểm tra dữ liệu/)).toBeNull()); expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn thao tác 1' })); expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Xác nhận riêng thao tác 1' })); expect(save().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Số tiền 1'), { target: { value: '130000' } }); expect(save().disabled).toBe(true);
    await waitFor(() => expect(screen.queryByText(/Đang kiểm tra dữ liệu/)).toBeNull()); expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Xác nhận riêng thao tác 1' })); fireEvent.click(save());
    expect(await screen.findByText(/Đã lưu 1 thao tác/)).toBeTruthy(); expect(db.rows.transactions[0].amount).toBe(130000);
  });

  it('shows a permission link and does not save when canceled or when a fresh conflict appears', async () => {
    const { dismiss } = page([{ type: 'journal.create', date: day, content: 'Riêng tư' }]);
    expect(screen.getByRole('link', { name: 'Mở Cài đặt AI' }).getAttribute('href')).toBe('/assistant/settings');
    await waitFor(() => expect(screen.queryByText(/Đang kiểm tra dữ liệu/)).toBeNull()); fireEvent.click(screen.getByRole('button', { name: 'Hủy / bỏ qua' })); expect(dismiss).toHaveBeenCalled(); expect(db.insert).not.toHaveBeenCalled();
    cleanup();
    page([{ type: 'event.create', title: 'Họp', date: day, start: '09:00', end: '10:00' }]);
    await waitFor(() => expect(save().disabled).toBe(false)); db.rows.events = [{ id: 'existing', title: 'Đã có lịch', startDate: `${day}T09:00`, endDate: `${day}T10:00` }]; fireEvent.click(save());
    expect(await screen.findByText(/1 mục chưa lưu/)).toBeTruthy(); expect(db.insert).not.toHaveBeenCalled(); expect(screen.getByText(/Đã có lịch/)).toBeTruthy();
  });
});
