import { normalizeAiDataAccess, normalizeAiWriteAccess, type AiDataAccess, type AiWriteAccess } from '../../shared/ai-settings';
import { aiOperationGroup, aiOperationValidation, type AiOperation, type AiOperationGroup } from '../../shared/ai-operations';
import type { Event, Task, User } from '../types';
import { applySavingsMovement, deleteData, deleteDebtRecord, deleteSavingsGoalRecord, fetchAiOperationRows, fetchUserProfile, getSession, insertData, recordDebtPayment, updateData } from '../lib/supabase';
import { aiMilestoneId, aiRecordId, aiSubtaskId, findCalendarConflicts, normalizeAiTitle, uniqueAiTitles } from './ai-planning';
import { eventDate, eventTime, getEventOccurrence } from './calendar';
import { debtPaymentBalance, getDebtPaid, getDebtRemaining, isLinkedTransaction, parsePositiveAmount } from './finance';
import { getErrorMessage } from './errors';
import { investmentMaturityDate, investmentTermFields, investmentValidation, isInterestInvestment } from '../../shared/investments';
import { taskStatusPatch, taskSubtasksPatch } from './tasks';

type Row = Record<string, any>;
export interface AiOperationOutcome { index: number; status: 'ready' | 'saved' | 'skipped' | 'error' | 'permission'; message?: string; targetId?: string }
export interface AiOperationDependencies {
  userId: string; access?: Partial<AiWriteAccess>; readAccess?: AiDataAccess; settings?: Record<string, unknown>;
  fetchRows: (table: string) => Promise<Row[]>; insert: (table: string, data: Row, idempotent?: boolean) => Promise<void>;
  update: (table: string, id: string, data: Row) => Promise<void>; remove: (table: string, id: string) => Promise<unknown>;
  savingsMovement: (id: string, amount: number, direction: 'deposit' | 'withdraw', createTransaction: boolean, date: string, requestId: string) => Promise<unknown>;
  debtPayment: (id: string, amount: number, createTransaction: boolean, date: string, requestId: string) => Promise<unknown>;
  deleteSavings: (id: string) => Promise<unknown>; deleteDebt: (id: string) => Promise<unknown>;
  updateSettings?: (settings: Record<string, unknown>) => Promise<boolean>; checkSession?: () => Promise<boolean>;
  refreshPermissions?: () => Promise<{ access?: Partial<AiWriteAccess>; readAccess?: AiDataAccess; settings?: Record<string, unknown> } | null>; now?: () => Date;
}

const tables: Record<string, string> = { task: 'tasks', event: 'events', journal: 'journal', transaction: 'transactions', budget: 'budgets', debt: 'debts', savings: 'savings_goals', investment: 'investments', goal: 'goals', habit: 'habits', activity: 'activities', notification: 'notifications' };
const tableOf = (operation: AiOperation): string | undefined => tables[operation.type.split('.')[0]];
const key = (operation: AiOperation): string => operation.type.split('.')[0];
const action = (operation: AiOperation): string => operation.type.split('.')[1];
const same = (left: unknown, right: unknown): boolean => typeof left === 'string' && typeof right === 'string' && normalizeAiTitle(left) === normalizeAiTitle(right);
const string = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const date = (value: unknown): string => string(value).split('T')[0];
const money = (value: unknown): number | null => typeof value === 'number' ? parsePositiveAmount(value) : null;
const equal = (left: unknown, right: unknown): boolean => left === right || (typeof left === 'string' && typeof right === 'string' && left.trim() === right.trim());
const dataFields = (operation: AiOperation, fields: string[]): Row => Object.fromEntries(fields.filter(field => operation[field as keyof AiOperation] !== undefined).map(field => [field, operation[field as keyof AiOperation]]));
const fieldsMatch = (row: Row, patch: Row): boolean => Object.entries(patch).every(([field, value]) => Array.isArray(value) ? JSON.stringify(row[field] || []) === JSON.stringify(value) : equal(row[field], value));
const idFor = (userId: string, operation: AiOperation, scope: string): string => aiRecordId(`${userId}|chat|${operation.type}|${scope}`);
const nowString = (deps: AiOperationDependencies): string => (deps.now?.() || new Date()).toISOString();
function failed(message: string): never { throw new Error(message); }

export function aiOperationDependencies(user: User, updateUser: (data: Partial<User>) => Promise<boolean>): AiOperationDependencies {
  let latestSettings = { ...user.settings };
  return {
    userId: user.id, access: user.settings.aiWriteAccess, readAccess: user.settings.aiDataAccess, settings: { ...user.settings },
    fetchRows: table => fetchAiOperationRows(table, user.id),
    insert: (table, data, idempotent) => insertData(table, { ...data, userId: user.id }, idempotent),
    update: (table, id, data) => updateData(table, id, data), remove: (table, id) => deleteData(table, id),
    savingsMovement: applySavingsMovement, debtPayment: recordDebtPayment, deleteSavings: deleteSavingsGoalRecord, deleteDebt: deleteDebtRecord,
    refreshPermissions: async () => {
      const profile = await fetchUserProfile(user.id);
      if (!profile || profile.id !== user.id) return null;
      const stored = profile.settings && typeof profile.settings === 'object' ? profile.settings : {};
      const settings = { ...user.settings, ...stored } as User['settings'];
      if (!Object.prototype.hasOwnProperty.call(stored, 'aiDataAccess')) delete settings.aiDataAccess;
      if (!Object.prototype.hasOwnProperty.call(stored, 'aiWriteAccess')) delete settings.aiWriteAccess;
      latestSettings = settings;
      return { access: settings.aiWriteAccess, readAccess: settings.aiDataAccess, settings };
    },
    updateSettings: async settings => { const saved = await updateUser({ settings: { ...latestSettings, ...settings } as User['settings'] }); if (saved) latestSettings = { ...latestSettings, ...settings } as User['settings']; return saved; },
  };
}

function permission(operation: AiOperation, access: AiWriteAccess): string | null {
  const group = aiOperationGroup(operation.type);
  if (!access[group]) return `Quyền ghi “${{ tasks: 'Công việc', calendar: 'Lịch & sự kiện', notes: 'Ghi chú', development: 'Phát triển bản thân', journal: 'Nhật ký', finance: 'Tài chính', notifications: 'Thông báo', settings: 'Cài đặt an toàn' }[group]}” đang tắt. Bật trong Cài đặt AI trước khi lưu.`;
  return null;
}

function requiredTables(operations: AiOperation[]): string[] {
  const tables = new Set<string>();
  for (const operation of operations) {
    const table = tableOf(operation); if (table) tables.add(table);
    if ((key(operation) === 'event' && (action(operation) === 'create' || action(operation) === 'update' && (operation.date || operation.start || operation.end || operation.allDay !== undefined))) || operation.taskRef) tables.add('tasks');
    if (operation.type === 'savings.movement') tables.add('savings_movements');
    if (operation.type === 'debt.payment') tables.add('debt_payments');
  }
  return [...tables];
}

function resolve(rows: Row[], operation: AiOperation): Row | undefined {
  const target = string(operation.target);
  if (!target) return undefined;
  const id = rows.find(row => row.id === target); if (id) return id;
  const module = key(operation);
  let candidates = rows.filter(row => {
    if (module === 'journal') return date(row.date) === target;
    if (module === 'transaction') return same(row.description, target) || same(row.category, target) || same(row.id, target);
    if (module === 'debt') return same(row.person, target);
    return same(row.title, target) || same(row.name, target);
  });
  if (candidates.length > 1) failed(`Có ${candidates.length} mục khớp “${target}”. Hãy nhập ID chính xác hoặc chọn một mục duy nhất.`);
  return candidates[0];
}

function taskReference(rows: Row[], reference: string): Row | undefined {
  const id = rows.find(row => row.id === reference); if (id) return id;
  const matches = rows.filter(row => same(row.title, reference));
  if (matches.length > 1) failed(`Có nhiều công việc tên “${reference}”. Hãy dùng ID hoặc đổi tên công việc.`);
  return matches[0];
}

function duplicate(rows: Row[], operation: AiOperation): Row | undefined {
  const module = key(operation);
  if (module === 'task' || module === 'goal') return rows.find(row => same(row.title, operation.title));
  if (module === 'habit' || module === 'activity' || module === 'savings' || module === 'budget') return rows.find(row => same(row.name, operation.name));
  if (module === 'note') return rows.find(row => same(row.title, operation.title) && (operation.content === undefined || equal(row.content, operation.content)));
  if (module === 'journal') return rows.find(row => date(row.date) === operation.date && equal(row.content || '', operation.content || ''));
  if (module === 'investment') return rows.find(row => same(row.name, operation.name) && row.type === operation.kind);
  if (module === 'debt') return rows.find(row => same(row.person, operation.person) && row.type === operation.kind && Number(row.amount) === operation.amount && date(row.dueDate) === (operation.dueDate || '') && equal(row.description || '', operation.description || ''));
  if (module === 'transaction') return rows.find(row => row.type === operation.kind && Number(row.amount) === operation.amount && same(row.category, operation.category) && date(row.date) === operation.date && equal(row.description || '', operation.description || ''));
  if (module === 'event') return rows.find(row => same(row.title, operation.title) && (eventDate(row.startDate) === operation.date || row.recurring && operation.date && getEventOccurrence(row as Event, operation.date)) && (operation.allDay ? !row.startDate?.includes('T') : eventTime(row.startDate, '') === operation.start && eventTime(row.endDate, '') === operation.end));
  return undefined;
}

function createScope(operation: AiOperation): string {
  const module = key(operation);
  if (module === 'task' || module === 'goal' || module === 'habit' || module === 'activity' || module === 'savings' || module === 'budget') return normalizeAiTitle(operation.title || operation.name || '');
  if (module === 'note') return `${normalizeAiTitle(operation.title || '')}|${operation.content || ''}`;
  if (module === 'journal') return `${operation.date || ''}|${operation.content || ''}`;
  if (module === 'investment') return `${normalizeAiTitle(operation.name || '')}|${operation.kind || ''}`;
  if (module === 'debt') return `${normalizeAiTitle(operation.person || '')}|${operation.kind}|${operation.amount}|${operation.dueDate || ''}|${operation.description || ''}`;
  if (module === 'transaction') return `${operation.kind}|${operation.amount}|${normalizeAiTitle(operation.category || '')}|${operation.date}|${operation.description || ''}`;
  return `${normalizeAiTitle(operation.title || '')}|${operation.date}|${operation.allDay ? 'all-day' : `${operation.start}|${operation.end}`}`;
}

function eventFields(operation: AiOperation, current?: Row): Row {
  const startDate = operation.date || (current?.startDate ? eventDate(current.startDate) : '');
  const currentAllDay = current ? !current.startDate?.includes('T') : false;
  const allDay = operation.allDay ?? (current ? (operation.start || operation.end ? false : currentAllDay) : false);
  const start = operation.start || (current && !currentAllDay ? eventTime(current.startDate, '') : '');
  const end = operation.end || (current && !currentAllDay ? eventTime(current.endDate, '') : '');
  if (allDay) return { startDate, endDate: startDate, start_time: null, end_time: null };
  if (!start || !end || end <= start) failed('Giờ kết thúc phải sau giờ bắt đầu.');
  return { startDate: `${startDate}T${start}`, endDate: `${startDate}T${end}` };
}

function eventConflicts(events: Row[], tasks: Row[], operation: AiOperation, current?: Row): string[] {
  const fields = eventFields(operation, current); const date = eventDate(fields.startDate);
  if (!date) failed('Chọn ngày sự kiện.');
  const allDay = !fields.startDate.includes('T');
  const conflicts = new Set<string>();
  for (const event of events) {
    if (event.id === current?.id || !getEventOccurrence(event as Event, date)) continue;
    if (allDay || !event.startDate?.includes('T')) { conflicts.add(String(event.title || 'Sự kiện')); continue; }
  }
  if (allDay) {
    for (const task of tasks) for (const sub of task.subtasks || []) if (!sub.completed && sub.status !== 'done' && sub.dueDate && date === eventDate(sub.dueDate) && sub.startTime && sub.endTime) conflicts.add(String(sub.title || task.title));
  } else {
    for (const conflict of findCalendarConflicts(events as Event[], tasks as Task[], { date, start: eventTime(fields.startDate, ''), end: eventTime(fields.endDate, '') }, current?.id)) conflicts.add(conflict.title);
  }
  return [...conflicts];
}

function patch(operation: AiOperation, fields: string[]): Row { return dataFields(operation, fields); }
function idResult(index: number, status: AiOperationOutcome['status'], message?: string, targetId?: string): AiOperationOutcome { return { index, status, ...(message ? { message } : {}), ...(targetId ? { targetId } : {}) }; }

async function run(operations: AiOperation[], deps: AiOperationDependencies, save: boolean): Promise<AiOperationOutcome[]> {
  if (!deps.userId) return operations.map((_, index) => idResult(index, 'permission', 'Bạn cần đăng nhập để sử dụng thao tác AI.'));
  const access = normalizeAiWriteAccess(deps.access);
  const readAccess = normalizeAiDataAccess(deps.readAccess);
  const state = new Map<string, Row[]>(); const loadErrors = new Map<string, string>();
  await Promise.all(requiredTables(operations.filter(operation => !permission(operation, access))).map(async table => { try { state.set(table, await deps.fetchRows(table)); } catch (error) { loadErrors.set(table, getErrorMessage(error) || 'Không thể đọc dữ liệu hiện tại.'); } }));
  const rows = (table: string): Row[] => { if (loadErrors.has(table)) failed(`Không thể kiểm tra ${table} hiện tại. ${loadErrors.get(table)}`); return state.get(table) || []; };
  const outcomes: AiOperationOutcome[] = [];
  const bulkDelete = save && operations.filter(operation => operation.type.endsWith('.delete')).length > 1;
  const createdTasks = new Map<string, { id: string; failed?: boolean }>();
  const selectedIndexes = operations.map((_, index) => index);
  const rank = (operation: AiOperation): number => operation.type === 'task.create' ? 0 : action(operation) === 'create' ? 1 : 2;
  const order = [...selectedIndexes].sort((left, right) => rank(operations[left]) - rank(operations[right]));

  for (const index of order) {
    const operation = operations[index]; const module = key(operation); const verb = action(operation); const table = tableOf(operation);
    const outcome = (status: AiOperationOutcome['status'], message?: string, targetId?: string) => { outcomes[index] = idResult(index, status, message, targetId); };
    try {
      const denied = permission(operation, access); if (denied) { outcome('permission', denied); continue; }
      if (bulkDelete && operation.type.endsWith('.delete')) failed('Không hỗ trợ xóa hàng loạt. Hãy chọn và xác nhận một mục mỗi lần.');
      const invalid = aiOperationValidation(operation); if (invalid) failed(invalid);
      if (module === 'settings') {
        const changes = patch(operation, ['theme', 'language', 'currency', 'fiscalYearStart']);
        if (fieldsMatch(deps.settings || {}, changes)) { outcome('skipped', 'Cài đặt đã giống yêu cầu.'); continue; }
        if (save && (!deps.updateSettings || !await deps.updateSettings(changes))) failed('Không thể lưu cài đặt. Vui lòng thử lại.');
        if (save) Object.assign(deps.settings || {}, changes);
        outcome(save ? 'saved' : 'ready', save ? 'Đã cập nhật cài đặt.' : 'Sẽ cập nhật cài đặt an toàn.'); continue;
      }
      if (!table) failed('Thao tác không được hỗ trợ.');
      const list = rows(table); let current: Row | undefined;
      if (verb !== 'create') current = resolve(list, operation);
      if (verb !== 'create' && !current) failed(`Không tìm thấy mục “${operation.target}”. Hãy kiểm tra tên hoặc ID.`);
      if (module === 'journal' && current?.locked !== false && (verb === 'update' || verb === 'append' || verb === 'delete')) {
        if (!access.lockedJournal || readAccess !== 'all_including_locked') { outcome('permission', 'Nhật ký khóa cần bật riêng quyền đọc và quyền sửa nhật ký khóa trong Cài đặt AI.'); continue; }
      }
      if (module === 'journal' && verb === 'update' && operation.locked === false && current?.locked !== false && !access.lockedJournal) { outcome('permission', 'Mở khóa nhật ký cần bật riêng quyền sửa nhật ký khóa.'); continue; }
      if (module === 'transaction' && current && (verb === 'update' || verb === 'delete') && isLinkedTransaction(current)) failed('Giao dịch liên kết phải được chỉnh sửa hoặc hoàn tác từ quỹ/nợ tương ứng.');
      const googleEvent = module === 'event' && Boolean(current?.googleEventId || current?.google_event_id || current?.googleReadOnly || current?.google_read_only);
      if (googleEvent && verb === 'delete') failed('Không thể xóa sự kiện Google từ Life OS. Hãy xóa trực tiếp trong Google Calendar.');
      if (googleEvent && verb === 'update') failed('Trợ lý AI không sửa sự kiện Google. Hãy mở trang Lịch của Life OS hoặc Google Calendar để chỉnh sửa.');
      if (module === 'event' && current?.recurring && ((verb === 'update' && (operation.date || operation.start || operation.end || operation.allDay !== undefined)) || verb === 'delete')) failed('Không dời hoặc xóa chuỗi lặp từ chat; hãy mở Lịch để chọn phạm vi sửa.');
      if (verb === 'create') {
        const existing = duplicate(list, operation);
        if (existing) { outcome('skipped', 'Mục tương tự đã có; không tạo trùng.', existing.id); if (module === 'task' && operation.title) createdTasks.set(normalizeAiTitle(operation.title), { id: existing.id }); continue; }
        const id = idFor(deps.userId, operation, createScope(operation));
        let data: Row = { id };
        if (module === 'task') data = { ...data, title: operation.title, description: operation.description || '', priority: operation.priority || 'medium', status: 'todo', completed: false, dueDate: operation.dueDate || null, category: operation.category || 'Công việc', ...(operation.assignee ? { assignee: operation.assignee } : {}), ...(operation.estimatedHours !== undefined ? { estimatedHours: operation.estimatedHours } : {}), createdAt: nowString(deps), subtasks: (operation.steps || []).map(title => ({ id: aiSubtaskId(id, title), title, completed: false, status: 'todo', priority: operation.priority || 'medium', ...(operation.dueDate ? { dueDate: operation.dueDate } : {}) })) };
        if (module === 'event') {
          const fields = eventFields(operation); const conflicts = eventConflicts(list, rows('tasks'), operation);
          if (conflicts.length) failed(`Khung giờ trùng ${conflicts.join(', ')}. Hãy sửa giờ hoặc bỏ chọn.`);
          let taskId: string | undefined;
          if (operation.taskRef) { const reference = createdTasks.get(normalizeAiTitle(operation.taskRef)); const task = reference && !reference.failed ? rows('tasks').find(row => row.id === reference.id) || { id: reference.id } : taskReference(rows('tasks'), operation.taskRef); if (!task) failed(`Không tìm thấy công việc liên kết “${operation.taskRef}”. Hãy chọn công việc tương ứng hoặc bỏ liên kết.`); taskId = task.id; }
          data = { ...data, title: operation.title, description: operation.description || 'Sự kiện được xác nhận từ trợ lý AI.', color: '#6366f1', recurring: null, ...fields, ...(taskId ? { taskId } : {}) };
        }
        if (module === 'note') data = { ...data, title: operation.title, content: operation.content || '', pinned: operation.pinned ?? false, color: '#fef3c7', createdAt: nowString(deps), updatedAt: nowString(deps) };
        if (module === 'journal') data = { ...data, date: operation.date, content: operation.content || '', mood: operation.mood ?? null, ...(operation.weight !== undefined ? { weight: operation.weight } : {}), ...(operation.sleepHours !== undefined ? { sleepHours: operation.sleepHours } : {}), locked: operation.locked ?? true, attachments: [], completedHabits: [] };
        if (module === 'transaction') data = { ...data, type: operation.kind, amount: money(operation.amount), category: operation.category, description: operation.description || '', date: operation.date, tags: operation.tags || [] };
        if (module === 'budget') data = { ...data, name: operation.name, category: operation.category || operation.name, limit: money(operation.limit), spent: 0, period: operation.period, startDate: operation.startDate };
        if (module === 'debt') data = { ...data, type: operation.kind, person: operation.person, amount: money(operation.amount), description: operation.description || '', dueDate: operation.dueDate || null, completed: false, paidAmount: 0 };
        if (module === 'savings') data = { ...data, name: operation.name, icon: '💰', color: '#6366f1', target: money(operation.targetAmount), current: 0, deadline: operation.deadline || null };
        if (module === 'investment') data = isInterestInvestment(operation.kind) ? { ...data, name: operation.name, type: operation.kind, ...investmentTermFields({ type: operation.kind, principal: operation.principal, annualRate: operation.annualRate, startDate: operation.startDate, maturityDate: operation.maturityDate || investmentMaturityDate(operation.startDate, operation.termMonths), termMonths: operation.termMonths, interestReceived: operation.interestReceived, institution: operation.institution }) } : { ...data, name: operation.name, type: operation.kind, quantity: operation.quantity, avgPrice: operation.avgPrice, currentPrice: operation.currentPrice };
        if (module === 'goal') data = { ...data, title: operation.title, category: operation.category || 'Cá nhân', deadline: operation.deadline || null, milestones: (operation.milestones || []).map(title => ({ id: aiMilestoneId(id, title), title, completed: false })) };
        if (module === 'habit') data = { ...data, name: operation.name, icon: '🎯', color: '#6366f1', frequency: operation.frequency || 'daily', completedDates: [], streak: 0 };
        if (module === 'activity') data = { ...data, name: operation.name, icon: '🏃', color: '#6366f1', unit: operation.unit || 'lần', targetPerDay: operation.targetPerDay ?? 1, logs: [] };
        if (save) await deps.insert(table, data, true);
        const row: Row = { ...data, userId: deps.userId };
        if (module === 'event' && data.start_time === null) { row.startDate = data.startDate; row.endDate = data.endDate; }
        if (module === 'task' && operation.title) createdTasks.set(normalizeAiTitle(operation.title), { id });
        list.push(row); outcome(save ? 'saved' : 'ready', save ? 'Đã lưu.' : 'Sẵn sàng lưu.', id); continue;
      }
      if (!current) failed('Không tìm thấy mục đã chọn.');
      if (verb === 'delete') {
        if (save) { if (module === 'debt') await deps.deleteDebt(current.id); else if (module === 'savings') await deps.deleteSavings(current.id); else await deps.remove(table, current.id); }
        list.splice(list.indexOf(current), 1); outcome(save ? 'saved' : 'ready', save ? 'Đã xóa một mục.' : 'Sẽ xóa một mục sau khi xác nhận riêng.', current.id); continue;
      }
      if (module === 'task' && verb === 'add_steps') {
        const steps = uniqueAiTitles(operation.steps || [], (current.subtasks || []).map((step: Row) => step.title));
        if (!steps.length) { outcome('skipped', 'Các bước đã có; không tạo trùng.', current.id); continue; }
        const subtasks = [...(current.subtasks || []), ...steps.map(title => ({ id: aiSubtaskId(current.id, title), title, completed: false, status: 'todo' as const, priority: 'medium' as const, ...(current.dueDate ? { dueDate: date(current.dueDate) } : {}) }))];
        const changes = taskSubtasksPatch(current, subtasks, nowString(deps));
        if (save) await deps.update(table, current.id, changes); Object.assign(current, changes); outcome(save ? 'saved' : 'ready', save ? `Đã thêm ${steps.length} bước.` : `Sẽ thêm ${steps.length} bước.`, current.id); continue;
      }
      if (module === 'task' && verb === 'complete') {
        const completed = operation.completed ?? true; const status = completed ? 'done' : current.status === 'done' ? 'todo' : current.status || 'todo'; const patch = taskStatusPatch(current, status, nowString(deps));
        if (fieldsMatch(current, { completed, status }) && fieldsMatch(current, { subtasks: patch.subtasks })) { outcome('skipped', 'Trạng thái đã giống yêu cầu.', current.id); continue; }
        if (save) await deps.update(table, current.id, patch); Object.assign(current, patch); outcome(save ? 'saved' : 'ready', undefined, current.id); continue;
      }
      if (module === 'goal' && verb === 'add_milestones') {
        const milestones = uniqueAiTitles(operation.milestones || [], (current.milestones || []).map((item: Row) => item.title));
        if (!milestones.length) { outcome('skipped', 'Các mốc đã có; không tạo trùng.', current.id); continue; }
        const next = [...(current.milestones || []), ...milestones.map(title => ({ id: aiMilestoneId(current.id, title), title, completed: false }))];
        if (save) await deps.update(table, current.id, { milestones: next }); current.milestones = next; outcome(save ? 'saved' : 'ready', save ? `Đã thêm ${milestones.length} mốc.` : `Sẽ thêm ${milestones.length} mốc.`, current.id); continue;
      }
      if (module === 'goal' && verb === 'complete_milestone') {
        const milestone = (current.milestones || []).find((item: Row) => same(item.title, operation.milestone)); if (!milestone) failed('Không tìm thấy mốc trong mục tiêu đã chọn.');
        const completed = operation.completed ?? true; if (Boolean(milestone.completed) === completed) { outcome('skipped', 'Mốc đã ở trạng thái này.', current.id); continue; }
        const milestones = (current.milestones || []).map((item: Row) => item.id === milestone.id ? { ...item, completed } : item);
        if (save) await deps.update(table, current.id, { milestones }); current.milestones = milestones; outcome(save ? 'saved' : 'ready', undefined, current.id); continue;
      }
      if (module === 'habit' && verb === 'complete') {
        const dates = new Set<string>(current.completedDates || []); const completed = operation.completed ?? true; if (dates.has(operation.date!) === completed) { outcome('skipped', 'Ngày này đã ở trạng thái yêu cầu.', current.id); continue; }
        if (completed) dates.add(operation.date!); else dates.delete(operation.date!); const completedDates = [...dates].sort();
        if (save) await deps.update(table, current.id, { completedDates }); current.completedDates = completedDates; outcome(save ? 'saved' : 'ready', undefined, current.id); continue;
      }
      if (module === 'activity' && verb === 'log') {
        const logs = [...(current.logs || [])]; const index = logs.findIndex((item: Row) => date(item.date) === operation.date); const value = operation.value!;
        if (index >= 0 && value === 0) { if (save) await deps.update(table, current.id, { logs: logs.filter((_, i) => i !== index) }); current.logs = logs.filter((_, i) => i !== index); outcome(save ? 'saved' : 'ready', 'Sẽ xóa log ngày này vì giá trị 0.', current.id); continue; }
        if (index >= 0 && logs[index].value === value && (operation.note === undefined || equal(logs[index].note, operation.note))) { outcome('skipped', 'Log ngày này đã giống yêu cầu.', current.id); continue; }
        if (value === 0) { outcome('skipped', 'Không có log ngày này để xóa.', current.id); continue; }
        const item = { ...(index >= 0 ? logs[index] : {}), date: operation.date, value, ...(operation.note !== undefined ? { note: operation.note } : {}) }; if (index >= 0) logs[index] = item; else logs.push(item);
        if (save) await deps.update(table, current.id, { logs }); current.logs = logs; outcome(save ? 'saved' : 'ready', undefined, current.id); continue;
      }
      if ((module === 'note' || module === 'journal') && verb === 'append') {
        const content = operation.content!.trim(); const existing = string(current.content); if (existing === content || existing.split(/\n\s*\n/).some(part => part.trim() === content)) { outcome('skipped', 'Đoạn này đã có; không thêm trùng.', current.id); continue; }
        const next = existing ? `${existing}\n\n${content}` : content; const patch = { content: next, ...(module === 'note' ? { updatedAt: nowString(deps) } : {}) };
        if (save) await deps.update(table, current.id, patch); Object.assign(current, patch); outcome(save ? 'saved' : 'ready', undefined, current.id); continue;
      }
      if (module === 'savings' && verb === 'movement') {
        const requestId = idFor(deps.userId, operation, `${current.id}|${operation.direction}|${operation.amount}|${operation.date}`);
        if ((state.get('savings_movements') || []).some(item => item.id === requestId)) { outcome('skipped', 'Thao tác quỹ đã được ghi; không tạo trùng.', current.id); continue; }
        if (operation.direction === 'withdraw' && operation.amount! > Number(current.current || 0)) failed('Không thể rút nhiều hơn số tiền trong quỹ.');
        if (save) await deps.savingsMovement(current.id, operation.amount!, operation.direction!, operation.createTransaction ?? false, operation.date!, requestId);
        current.current = Number(current.current || 0) + (operation.direction === 'deposit' ? operation.amount! : -operation.amount!); outcome(save ? 'saved' : 'ready', save ? 'Đã ghi nạp/rút quỹ.' : 'Sẽ ghi nạp/rút quỹ; không chuyển tiền thực tế.', current.id); continue;
      }
      if (module === 'debt' && verb === 'payment') {
        const requestId = idFor(deps.userId, operation, `${current.id}|${operation.amount}|${operation.date}`);
        if ((state.get('debt_payments') || []).some(item => item.id === requestId)) { outcome('skipped', 'Thanh toán này đã được ghi; không tạo trùng.', current.id); continue; }
        const remaining = getDebtRemaining(current as any); if (operation.amount! > remaining) failed('Số tiền không được vượt quá phần nợ còn lại.');
        if (save) await deps.debtPayment(current.id, operation.amount!, operation.createTransaction ?? false, operation.date!, requestId);
        const nextBalance = debtPaymentBalance(current as any, operation.amount!); current.paidAmount = nextBalance.paidAmount; current.completed = nextBalance.completed; outcome(save ? 'saved' : 'ready', save ? 'Đã ghi thanh toán/thu nợ.' : 'Sẽ ghi thanh toán/thu nợ; không chuyển tiền thực tế.', current.id); continue;
      }
      if (module === 'notification' && verb === 'read') {
        if (current.read) { outcome('skipped', 'Thông báo đã được đánh dấu đã đọc.', current.id); continue; }
        if (save) await deps.update(table, current.id, { read: true }); current.read = true; outcome(save ? 'saved' : 'ready', undefined, current.id); continue;
      }
      if (verb === 'update') {
        let changes: Row = {};
        if (module === 'task') { changes = patch(operation, ['title', 'description', 'priority', 'status', 'dueDate', 'category', 'assignee', 'estimatedHours']); if (operation.status) Object.assign(changes, taskStatusPatch(current, operation.status, nowString(deps))); }
        if (module === 'event') { if (operation.title !== undefined) changes.title = operation.title; if (operation.description !== undefined) changes.description = operation.description; if (operation.date || operation.start || operation.end || operation.allDay !== undefined) changes = { ...changes, ...eventFields(operation, current) }; if (operation.taskRef) { const task = taskReference(rows('tasks'), operation.taskRef); if (!task) failed(`Không tìm thấy công việc liên kết “${operation.taskRef}”.`); changes.taskId = task.id; } if (Object.keys(changes).some(field => ['startDate', 'endDate', 'start_time', 'end_time'].includes(field))) { const conflicts = eventConflicts(list, rows('tasks'), { ...operation, date: operation.date || eventDate(current.startDate), start: operation.start || (current.startDate?.includes('T') ? eventTime(current.startDate, '') : undefined), end: operation.end || (current.endDate?.includes('T') ? eventTime(current.endDate, '') : undefined), allDay: operation.allDay ?? !current.startDate?.includes('T') }, current); if (conflicts.length) failed(`Khung giờ trùng ${conflicts.join(', ')}. Hãy sửa giờ hoặc bỏ chọn.`); } }
        if (module === 'note') { changes = patch(operation, ['title', 'content', 'pinned']); if (Object.keys(changes).length) changes.updatedAt = nowString(deps); }
        if (module === 'journal') changes = patch(operation, ['date', 'content', 'mood', 'weight', 'sleepHours', 'locked']);
        if (module === 'transaction') { changes = patch(operation, ['amount', 'category', 'description', 'date', 'tags']); if (operation.kind) changes.type = operation.kind; }
        if (module === 'budget') changes = patch(operation, ['name', 'category', 'limit', 'period', 'startDate']);
        if (module === 'debt') { changes = patch(operation, ['person', 'amount', 'description', 'dueDate']); if (operation.kind) changes.type = operation.kind; if (operation.amount !== undefined && operation.amount < getDebtPaid(current as any)) failed('Không thể giảm khoản nợ xuống dưới số tiền đã thanh toán.'); if (operation.kind && operation.kind !== current.type && getDebtPaid(current as any) > 0) failed('Không thể đổi loại khoản nợ đã thanh toán.'); }
        if (module === 'savings') { changes = patch(operation, ['name', 'deadline']); if (operation.targetAmount !== undefined) changes.target = operation.targetAmount; }
        if (module === 'investment') {
          const type = operation.kind || current.type;
          if (operation.kind && isInterestInvestment(operation.kind) !== isInterestInvestment(current.type)) {
            const switching = operation.kind && isInterestInvestment(operation.kind) ? { type, principal: operation.principal, annualRate: operation.annualRate, startDate: operation.startDate, maturityDate: operation.maturityDate || investmentMaturityDate(operation.startDate, operation.termMonths), termMonths: operation.termMonths, interestReceived: operation.interestReceived, institution: operation.institution } : { type, quantity: operation.quantity, avgPrice: operation.avgPrice, currentPrice: operation.currentPrice };
            if (isInterestInvestment(type)) { if (type === 'deposit' && (operation.principal === undefined || operation.annualRate === undefined || !operation.startDate || !operation.maturityDate && !investmentMaturityDate(operation.startDate, operation.termMonths))) failed('Nhập tiền gửi, lãi suất, ngày gửi và ngày đáo hạn khi đổi sang sổ tiết kiệm.'); }
            else if (operation.quantity === undefined || operation.avgPrice === undefined || operation.currentPrice === undefined) failed('Nhập số lượng, giá vốn và giá hiện tại khi đổi sang tài sản thị trường.');
            const issue = investmentValidation(switching); if (issue) failed(issue);
            changes = isInterestInvestment(type) ? investmentTermFields(switching) : { ...switching, principal: null, annualRate: null, startDate: null, maturityDate: null, termMonths: null, interestReceived: null, institution: null };
          } else if (isInterestInvestment(type)) {
            const fields = patch(operation, ['principal', 'annualRate', 'startDate', 'maturityDate', 'termMonths', 'interestReceived', 'institution']);
            const merged = { type, principal: current.principal ?? current.avgPrice, annualRate: current.annualRate, startDate: current.startDate, maturityDate: current.maturityDate, termMonths: current.termMonths, interestReceived: current.interestReceived, institution: current.institution, ...fields };
            if ((fields.termMonths !== undefined || fields.startDate !== undefined) && fields.maturityDate === undefined && merged.termMonths && merged.startDate) { const maturity = investmentMaturityDate(merged.startDate, merged.termMonths); if (maturity) { merged.maturityDate = maturity; fields.maturityDate = maturity; } }
            const issue = investmentValidation(merged); if (issue) failed(issue);
            changes = { ...fields, ...(fields.principal !== undefined ? { quantity: 1, avgPrice: fields.principal, currentPrice: fields.principal } : {}) };
          } else changes = patch(operation, ['quantity', 'avgPrice', 'currentPrice']);
          if (operation.name !== undefined) changes.name = operation.name;
          if (operation.kind) changes.type = operation.kind;
          const issue = !isInterestInvestment(type) ? investmentValidation({ type, quantity: changes.quantity ?? current.quantity, avgPrice: changes.avgPrice ?? current.avgPrice, currentPrice: changes.currentPrice ?? current.currentPrice }) : null; if (issue) failed(issue);
        }
        if (module === 'goal') { changes = patch(operation, ['title', 'category', 'deadline']); if (operation.milestones) { const existing = current.milestones || []; const next = uniqueAiTitles(operation.milestones, existing.map((item: Row) => item.title)); if (next.length) changes.milestones = [...existing, ...next.map(title => ({ id: aiMilestoneId(current.id, title), title, completed: false }))]; } }
        if (module === 'habit') changes = patch(operation, ['name', 'frequency']);
        if (module === 'activity') changes = patch(operation, ['name', 'unit', 'targetPerDay']);
        if (['task', 'goal', 'habit', 'activity', 'savings', 'budget'].includes(module)) {
          const field = module === 'task' || module === 'goal' ? 'title' : 'name';
          if (changes[field] && list.some(row => row.id !== current!.id && same(row[field], changes[field]))) failed('Tên này đã tồn tại. Hãy chọn tên khác để tránh trùng.');
        }
        if (module === 'investment' && changes.name && list.some(row => row.id !== current!.id && same(row.name, changes.name) && row.type === (changes.type || current!.type))) failed('Tài sản cùng tên và loại đã tồn tại.');
        if (!Object.keys(changes).length) failed('Chọn ít nhất một trường cần sửa.');
        const comparable = { ...changes }; if (module === 'note') delete comparable.updatedAt;
        if (fieldsMatch(current, comparable)) { outcome('skipped', 'Dữ liệu đã giống yêu cầu; không thay đổi.', current.id); continue; }
        if (save) await deps.update(table, current.id, changes); Object.assign(current, changes); outcome(save ? 'saved' : 'ready', undefined, current.id); continue;
      }
      failed('Thao tác không được hỗ trợ.');
    } catch (error) {
      if (module === 'task' && verb === 'create' && operation.title) createdTasks.set(normalizeAiTitle(operation.title), { id: '', failed: true });
      outcome('error', getErrorMessage(error) || 'Không thể thực hiện thao tác. Vui lòng thử lại.');
    }
  }
  return operations.map((_, index) => outcomes[index] || idResult(index, 'error', 'Không thể xử lý thao tác.'));
}

export function inspectAiOperations(operations: AiOperation[], deps: AiOperationDependencies): Promise<AiOperationOutcome[]> { return run(operations, deps, false); }
export async function applyAiOperations(operations: AiOperation[], deps: AiOperationDependencies): Promise<AiOperationOutcome[]> {
  let validSession = false;
  try { validSession = deps.checkSession ? await deps.checkSession() : await getSession().then(session => Boolean(session?.access_token && session.user?.id === deps.userId)); }
  catch { return operations.map((_, index) => idResult(index, 'permission', 'Không thể xác minh phiên đăng nhập. Vui lòng thử lại.')); }
  if (!validSession) return operations.map((_, index) => idResult(index, 'permission', 'Phiên đăng nhập đã thay đổi hoặc hết hạn. Vui lòng đăng nhập lại.'));
  if (deps.refreshPermissions) {
    try {
      const fresh = await deps.refreshPermissions();
      if (!fresh) return operations.map((_, index) => idResult(index, 'permission', 'Không thể xác minh quyền ghi hiện tại. Vui lòng tải lại hoặc kiểm tra Cài đặt AI.'));
      return await run(operations, { ...deps, ...fresh }, true);
    } catch { return operations.map((_, index) => idResult(index, 'permission', 'Không thể kiểm tra quyền ghi hiện tại. Vui lòng thử lại trước khi lưu.')); }
  }
  return run(operations, deps, true);
}

export function aiOperationTable(operation: AiOperation): string | undefined { return tableOf(operation); }
export function aiOperationGroupLabel(group: AiOperationGroup): string { return { tasks: 'Công việc', calendar: 'Lịch', notes: 'Ghi chú', journal: 'Nhật ký', finance: 'Tài chính', development: 'Phát triển bản thân', notifications: 'Thông báo', settings: 'Cài đặt' }[group]; }
