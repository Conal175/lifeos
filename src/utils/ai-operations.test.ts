import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_WRITE_ACCESS } from '../../shared/ai-settings';
import type { AiOperation } from '../../shared/ai-operations';
import { aiOperationDependencies, applyAiOperations, inspectAiOperations, type AiOperationDependencies } from './ai-operations';
import type { User } from '../types';

const day = '2026-12-21';
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function setup(seed: Record<string, any[]> = {}, options: Partial<AiOperationDependencies> = {}) {
  const data = clone(seed);
  const deps: AiOperationDependencies = {
    userId: 'user-1', access: DEFAULT_AI_WRITE_ACCESS, readAccess: 'off', settings: { theme: 'light', currency: 'VND' },
    fetchRows: vi.fn(async (table: string) => clone(data[table] || [])),
    insert: vi.fn(async (table: string, row: any) => { (data[table] ||= []).push(clone(row)); }),
    update: vi.fn(async (table: string, id: string, patch: any) => { const row = (data[table] || []).find(item => item.id === id); if (row) Object.assign(row, clone(patch)); }),
    remove: vi.fn(async (table: string, id: string) => { data[table] = (data[table] || []).filter(item => item.id !== id); return true; }),
    savingsMovement: vi.fn(async (id: string, amount: number, direction: string, _create: boolean, date: string, requestId: string) => { (data.savings_movements ||= []).push({ id: requestId, goalId: id, amount, direction, date }); return true; }),
    debtPayment: vi.fn(async (id: string, amount: number, _create: boolean, date: string, requestId: string) => { (data.debt_payments ||= []).push({ id: requestId, debtId: id, amount, date }); return true; }),
    deleteSavings: vi.fn(async () => true), deleteDebt: vi.fn(async () => true), updateSettings: vi.fn(async () => true), checkSession: vi.fn(async () => true), now: () => new Date('2026-12-21T03:00:00Z'), ...options,
  };
  return { deps, data };
}
const operations = (...items: AiOperation[]) => items;

describe('AI operation execution', () => {
  it('previews daily tasks, subtasks and linked timed/all-day events without writing, then saves tasks first', async () => {
    const { deps, data } = setup();
    const input = operations({ type: 'event.create', title: 'Viết báo cáo', date: day, start: '09:00', end: '10:00', taskRef: 'Soạn báo cáo' }, { type: 'task.create', title: 'Soạn báo cáo', dueDate: day, steps: ['Thu thập', 'Viết'], priority: 'high' }, { type: 'event.create', title: 'Nghỉ', date: '2026-12-22', allDay: true });
    expect((await inspectAiOperations(input, deps)).map(item => item.status)).toEqual(['ready', 'ready', 'ready']);
    expect(deps.insert).not.toHaveBeenCalled();
    const result = await applyAiOperations(input, deps);
    expect(result.map(item => item.status)).toEqual(['saved', 'saved', 'saved']);
    expect(vi.mocked(deps.insert).mock.calls.map(call => call[0])).toEqual(['tasks', 'events', 'events']);
    expect(data.tasks[0]).toMatchObject({ title: 'Soạn báo cáo', priority: 'high', dueDate: day, subtasks: [{ title: 'Thu thập', completed: false }, { title: 'Viết', completed: false }] });
    expect(data.events[0]).toMatchObject({ title: 'Viết báo cáo', taskId: data.tasks[0].id, startDate: `${day}T09:00`, endDate: `${day}T10:00` });
    expect(data.events[1]).toMatchObject({ title: 'Nghỉ', startDate: '2026-12-22', start_time: null, end_time: null });
    expect((await applyAiOperations(input, deps)).map(item => item.status)).toEqual(['skipped', 'skipped', 'skipped']);
    expect(deps.insert).toHaveBeenCalledTimes(3);
  });

  it('synchronizes parent and step completion for AI updates and reopens done tasks when adding steps', async () => {
    const { deps, data } = setup({ tasks: [{ id: 'task', title: 'Việc có bước', status: 'todo', completed: false, dueDate: day, subtasks: [{ id: 's1', title: 'Bước cũ', completed: false, status: 'todo' }] }] });
    expect((await applyAiOperations([{ type: 'task.complete', target: 'task' }], deps))[0].status).toBe('saved');
    expect(data.tasks[0]).toMatchObject({ status: 'done', completed: true, subtasks: [{ id: 's1', completed: true, status: 'done' }] });
    expect((await applyAiOperations([{ type: 'task.add_steps', target: 'task', steps: ['Bước mới'] }], deps))[0].status).toBe('saved');
    expect(data.tasks[0]).toMatchObject({ status: 'in_progress', completed: false, completedAt: null, subtasks: [{ id: 's1', completed: true }, { title: 'Bước mới', completed: false, status: 'todo', dueDate: day }] });
    expect((await applyAiOperations([{ type: 'task.add_steps', target: 'task', steps: ['Bước mới'] }], deps))[0].status).toBe('skipped');
    expect((await applyAiOperations([{ type: 'task.update', target: 'task', status: 'done' }], deps))[0].status).toBe('saved');
    expect(data.tasks[0].subtasks.every((step: any) => step.completed && step.status === 'done')).toBe(true);
    expect((await applyAiOperations([{ type: 'task.complete', target: 'task', completed: false }], deps))[0].status).toBe('saved');
    expect(data.tasks[0]).toMatchObject({ status: 'todo', completed: false, completedAt: null, subtasks: [{ completed: false, status: 'todo' }, { completed: false, status: 'todo' }] });
  });

  it('checks recurring events and scheduled subtasks, and refuses an event when a selected task failed', async () => {
    const { deps } = setup({ events: [{ id: 'recurring', title: 'Họp tuần', startDate: '2026-12-14T09:00', endDate: '2026-12-14T10:00', recurring: 'weekly' }], tasks: [{ id: 'task', title: 'Công việc', subtasks: [{ id: 's', title: 'Bước có giờ', dueDate: day, startTime: '11:00', endTime: '12:00' }] }] });
    const input = operations({ type: 'event.create', title: 'Trùng lịch lặp', date: day, start: '09:30', end: '10:30' }, { type: 'event.create', title: 'Trùng bước', date: day, start: '11:30', end: '12:30' });
    const result = await inspectAiOperations(input, deps);
    expect(result[0].message).toContain('Họp tuần'); expect(result[1].message).toContain('Bước có giờ'); expect(deps.insert).not.toHaveBeenCalled();
    const failed = setup({}, { insert: vi.fn(async () => { throw new Error('Không thể lưu công việc'); }) });
    expect((await applyAiOperations(operations({ type: 'event.create', title: 'Liên kết', date: day, start: '09:00', end: '10:00', taskRef: 'Việc lỗi' }, { type: 'task.create', title: 'Việc lỗi' }), failed.deps)).map(item => item.status)).toEqual(['error', 'error']);
    expect(failed.deps.insert).toHaveBeenCalledTimes(1);
  });

  it('refuses ambiguous targets, unsafe linked edits and recurring deletes, and rechecks fresh data on save', async () => {
    const { deps } = setup({ tasks: [{ id: 'n1', title: 'Trùng tên' }, { id: 'n2', title: 'Trùng tên' }], transactions: [{ id: 'tx', description: 'Liên kết', savingsMovementId: 'movement' }], events: [{ id: 'rec', title: 'Họp', startDate: '2026-12-14T09:00', endDate: '2026-12-14T10:00', recurring: 'weekly' }] });
    const result = await inspectAiOperations(operations({ type: 'task.update', target: 'Trùng tên', description: 'Nội dung' }, { type: 'transaction.delete', target: 'tx' }, { type: 'event.delete', target: 'rec' }), { ...deps, access: { ...DEFAULT_AI_WRITE_ACCESS, finance: true } });
    expect(result[0].message).toContain('2 mục'); expect(result[1].message).toContain('liên kết'); expect(result[2].message).toContain('chuỗi lặp');
    const fresh = setup({}, { fetchRows: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'exists', title: 'Việc' }]) });
    expect((await inspectAiOperations([{ type: 'task.create', title: 'Việc' }], fresh.deps))[0].status).toBe('ready');
    expect((await applyAiOperations([{ type: 'task.create', title: 'Việc' }], fresh.deps))[0].status).toBe('skipped'); expect(fresh.deps.insert).not.toHaveBeenCalled();
  });

  it('directs Google event edits to Calendar and refuses deletion without writing', async () => {
    const { deps } = setup({ events: [{ id: 'google', title: 'Họp Google', googleEventId: 'g1' }] });
    const input: AiOperation[] = [{ type: 'event.update', target: 'google', title: 'Đổi' }, { type: 'event.delete', target: 'google' }];
    const result = await inspectAiOperations(input, deps);
    expect(result.map(item => item.status)).toEqual(['error', 'error']); expect(result[0].message).toContain('trang Lịch'); expect(result[1].message).toContain('Không thể xóa sự kiện Google');
    const saved = await applyAiOperations(input, deps); expect(saved.map(item => item.status)).toEqual(['error', 'error']); expect(deps.update).not.toHaveBeenCalled(); expect(deps.remove).not.toHaveBeenCalled();
  });

  it('blocks bulk deletion while allowing a single explicitly selected deletion', async () => {
    const { deps } = setup({ tasks: [{ id: 'a', title: 'Một' }, { id: 'b', title: 'Hai' }] });
    const input = operations({ type: 'task.delete', target: 'a' }, { type: 'task.delete', target: 'b' });
    expect((await inspectAiOperations(input, deps)).map(item => item.status)).toEqual(['ready', 'ready']);
    expect((await applyAiOperations(input, deps)).map(item => item.status)).toEqual(['error', 'error']); expect(deps.remove).not.toHaveBeenCalled();
    expect((await applyAiOperations([input[0]], deps))[0].status).toBe('saved'); expect(deps.remove).toHaveBeenCalledTimes(1);
  });

  it('blocks renaming to an existing title rather than creating ambiguous targets', async () => {
    const { deps } = setup({ tasks: [{ id: 'a', title: 'Một' }, { id: 'b', title: 'Hai' }] });
    const result = await inspectAiOperations([{ type: 'task.update', target: 'a', title: 'Hai' }], deps);
    expect(result[0].status).toBe('error'); expect(result[0].message).toContain('đã tồn tại'); expect(deps.update).not.toHaveBeenCalled();
  });

  it('separates read and write consent and blocks sensitive operations by default', async () => {
    const { deps } = setup({ journal: [{ id: 'j', date: day, content: 'Riêng tư', locked: true }], notifications: [{ id: 'n', title: 'Thông báo' }] });
    const input = operations({ type: 'task.create', title: 'Việc' }, { type: 'journal.create', date: day, content: 'Mới' }, { type: 'transaction.create', kind: 'expense', amount: 100, category: 'Ăn', date: day }, { type: 'notification.read', target: 'n' }, { type: 'settings.update', theme: 'dark' });
    const denied = await applyAiOperations(input, deps);
    expect(denied.map(item => item.status)).toEqual(['saved', 'permission', 'permission', 'permission', 'permission']);
    expect(vi.mocked(deps.fetchRows).mock.calls.map(call => call[0])).toEqual(['tasks']);
    const locked = await applyAiOperations([{ type: 'journal.update', target: day, content: 'Đổi' }], { ...deps, access: { ...DEFAULT_AI_WRITE_ACCESS, journal: true } });
    expect(locked[0].status).toBe('permission');
    expect(deps.update).not.toHaveBeenCalled();
    expect((await applyAiOperations([{ type: 'journal.update', target: day, content: 'Đổi' }], { ...deps, readAccess: 'all_including_locked', access: { ...DEFAULT_AI_WRITE_ACCESS, journal: true, lockedJournal: true } }))[0].status).toBe('saved');
  });

  it('rechecks saved write and locked-read permissions before applying', async () => {
    const revoked = setup({}, { access: { ...DEFAULT_AI_WRITE_ACCESS, finance: true }, refreshPermissions: vi.fn(async () => ({ access: { ...DEFAULT_AI_WRITE_ACCESS, finance: false } })) });
    expect((await applyAiOperations([{ type: 'transaction.create', kind: 'expense', amount: 10, category: 'Ăn', date: day }], revoked.deps))[0].status).toBe('permission'); expect(revoked.deps.insert).not.toHaveBeenCalled();
    const unavailable = setup({}, { refreshPermissions: vi.fn(async () => { throw new Error('offline'); }) });
    expect((await applyAiOperations([{ type: 'task.create', title: 'Việc' }], unavailable.deps))[0].status).toBe('permission'); expect(unavailable.deps.fetchRows).not.toHaveBeenCalled();
  });

  it('creates journal locked by default and rejects session changes without any writes', async () => {
    const { deps, data } = setup({}, { access: { ...DEFAULT_AI_WRITE_ACCESS, journal: true } });
    expect((await applyAiOperations([{ type: 'journal.create', date: day, content: 'Cá nhân' }], deps))[0].status).toBe('saved'); expect(data.journal[0].locked).toBe(true);
    const expired = setup({}, { checkSession: vi.fn(async () => false) });
    expect((await applyAiOperations([{ type: 'task.create', title: 'Không lưu' }], expired.deps))[0].status).toBe('permission'); expect(expired.deps.fetchRows).not.toHaveBeenCalled(); expect(expired.deps.insert).not.toHaveBeenCalled();
  });

  it('allows distinct journal entries on the same day but deduplicates identical content', async () => {
    const { deps, data } = setup({ journal: [{ id: 'existing', date: day, content: 'Bài cũ', locked: true }] }, { access: { ...DEFAULT_AI_WRITE_ACCESS, journal: true } });
    const input: AiOperation[] = [{ type: 'journal.create', date: day, content: 'Bài mới' }, { type: 'journal.create', date: day, content: 'Bài mới' }];
    expect((await applyAiOperations(input, deps)).map(item => item.status)).toEqual(['saved', 'skipped']); expect(data.journal).toHaveLength(2); expect(data.journal[1]).toMatchObject({ content: 'Bài mới', mood: null, locked: true });
    expect((await inspectAiOperations([{ type: 'journal.update', target: day, content: 'Không tự chọn' }], deps))[0].message).toContain('2 mục khớp');
  });

  it('rejects retired Notes operations and supports goals, habits and activity history without duplicating steps or logs', async () => {
    const { deps, data } = setup({ notes: [{ id: 'note', title: 'Ghi chú', content: 'Đoạn cũ' }], goals: [{ id: 'goal', title: 'Mục tiêu', milestones: [{ id: 'm', title: 'Mốc cũ', completed: false }] }], habits: [{ id: 'habit', name: 'Đọc', completedDates: [] }], activities: [{ id: 'activity', name: 'Chạy', logs: [] }] });
    const input = operations({ type: 'note.append', target: 'note', content: 'Đoạn mới' }, { type: 'goal.add_milestones', target: 'goal', milestones: ['Mốc cũ', 'Mốc mới'] }, { type: 'habit.complete', target: 'habit', date: day }, { type: 'activity.log', target: 'activity', date: day, value: 3, note: 'km' });
    expect((await applyAiOperations(input, deps)).map(item => item.status)).toEqual(['error', 'saved', 'saved', 'saved']);
    expect(data.notes[0].content).toBe('Đoạn cũ'); expect(data.goals[0].milestones).toHaveLength(2); expect(data.habits[0].completedDates).toEqual([day]); expect(data.activities[0].logs).toEqual([{ date: day, value: 3, note: 'km' }]);
    expect((await applyAiOperations(input, deps)).map(item => item.status)).toEqual(['error', 'skipped', 'skipped', 'skipped']);
  });

  it('uses finance RPCs, idempotent request IDs and refuses overdrawn or overpaid amounts', async () => {
    const { deps } = setup({ savings_goals: [{ id: 's', name: 'Dự phòng', current: 100 }], debts: [{ id: 'd', person: 'Lan', amount: 100, paidAmount: 20, completed: false }] }, { access: { ...DEFAULT_AI_WRITE_ACCESS, finance: true } });
    const movement: AiOperation = { type: 'savings.movement', target: 's', direction: 'withdraw', amount: 25, date: day };
    const payment: AiOperation = { type: 'debt.payment', target: 'd', amount: 30, date: day };
    expect((await applyAiOperations([movement, payment], deps)).map(item => item.status)).toEqual(['saved', 'saved']);
    expect(deps.savingsMovement).toHaveBeenCalledWith('s', 25, 'withdraw', false, day, expect.any(String)); expect(deps.debtPayment).toHaveBeenCalledWith('d', 30, false, day, expect.any(String));
    expect((await applyAiOperations([movement, payment], deps)).map(item => item.status)).toEqual(['skipped', 'skipped']);
    expect((await inspectAiOperations([{ ...movement, amount: 101 }, { ...payment, amount: 101 }], deps)).map(item => item.status)).toEqual(['error', 'error']);
    expect((await applyAiOperations([{ type: 'savings.delete', target: 's' }], deps))[0].status).toBe('saved'); expect((await applyAiOperations([{ type: 'debt.delete', target: 'd' }], deps))[0].status).toBe('saved'); expect(deps.deleteSavings).toHaveBeenCalledWith('s'); expect(deps.deleteDebt).toHaveBeenCalledWith('d');
  });

  it('creates and updates controlled finance, marks one notification, and updates only safe settings', async () => {
    const { deps, data } = setup({ notifications: [{ id: 'n', title: 'Thông báo', read: false }] }, { access: { ...DEFAULT_AI_WRITE_ACCESS, finance: true, notifications: true, settings: true } });
    const input = operations({ type: 'transaction.create', kind: 'expense', amount: 120000, category: 'Ăn uống', date: day }, { type: 'budget.create', name: 'Ăn', limit: 3000000, period: 'month', startDate: day }, { type: 'debt.create', kind: 'owe', person: 'Lan', amount: 500000 }, { type: 'savings.create', name: 'Dự phòng', targetAmount: 10000000 }, { type: 'investment.create', name: 'VNM', kind: 'stock', quantity: 2, avgPrice: 100, currentPrice: 120 }, { type: 'notification.read', target: 'n' }, { type: 'settings.update', theme: 'dark' });
    expect((await applyAiOperations(input, deps)).map(item => item.status)).toEqual(['saved', 'saved', 'saved', 'saved', 'saved', 'saved', 'saved']);
    expect(data.transactions[0]).toMatchObject({ type: 'expense', amount: 120000 }); expect(data.budgets[0]).toMatchObject({ limit: 3000000 }); expect(data.debts[0]).toMatchObject({ paidAmount: 0 }); expect(data.savings_goals[0]).toMatchObject({ current: 0 }); expect(data.investments[0]).toMatchObject({ avgPrice: 100 }); expect(data.notifications[0].read).toBe(true); expect(deps.updateSettings).toHaveBeenCalledWith({ theme: 'dark' });
  });

  it('previews and saves deposit terms and cumulative bank interest without a cash transaction', async () => {
    const { deps, data } = setup({}, { access: { ...DEFAULT_AI_WRITE_ACCESS, finance: true } });
    const input: AiOperation[] = [{ type: 'investment.create', name: 'Sổ', kind: 'deposit', principal: 1000000, annualRate: 5.5, startDate: '2026-01-31', termMonths: 6 }, { type: 'investment.create', name: 'Lãi', kind: 'bank_interest', interestReceived: 250 }];
    expect((await inspectAiOperations(input, deps)).map(item => item.status)).toEqual(['ready', 'ready']); expect(deps.insert).not.toHaveBeenCalled();
    expect((await applyAiOperations(input, deps)).map(item => item.status)).toEqual(['saved', 'saved']);
    expect(data.investments[0]).toMatchObject({ type: 'deposit', quantity: 1, avgPrice: 1000000, currentPrice: 1000000, principal: 1000000, maturityDate: '2026-07-31' });
    expect(data.investments[1]).toMatchObject({ type: 'bank_interest', principal: 0, interestReceived: 250 }); expect(data.transactions).toBeUndefined();
  });

  it('keeps permission settings out of safe updates and validates missing data before writes', async () => {
    const { deps } = setup({}, { access: { ...DEFAULT_AI_WRITE_ACCESS, finance: true, settings: true } });
    const result = await inspectAiOperations([{ type: 'task.create' }, { type: 'transaction.create', kind: 'expense', amount: 10.123, category: 'Ăn', date: day }, { type: 'settings.update', aiDataAccess: 'all' } as unknown as AiOperation], deps);
    expect(result.map(item => item.status)).toEqual(['error', 'error', 'error']); expect(deps.insert).not.toHaveBeenCalled(); expect(deps.updateSettings).not.toHaveBeenCalled();
    const user = { id: 'u', settings: { aiWriteAccess: { finance: true } } } as User;
    const update = vi.fn(); expect(aiOperationDependencies(user, update)).toMatchObject({ userId: 'u', access: { finance: true } });
  });
});
