import { isAiDate } from './ai-actions.js';
import { INVESTMENT_TYPES, investmentMaturityDate, investmentValidation, isInterestInvestment, type InvestmentType } from './investments.js';

export const AI_OPERATION_TYPES = [
  'task.create', 'task.update', 'task.add_steps', 'task.complete', 'task.delete',
  'event.create', 'event.update', 'event.delete',
  'note.create', 'note.update', 'note.append', 'note.delete',
  'journal.create', 'journal.update', 'journal.append', 'journal.delete',
  'transaction.create', 'transaction.update', 'transaction.delete',
  'budget.create', 'budget.update', 'budget.delete',
  'debt.create', 'debt.update', 'debt.payment', 'debt.delete',
  'savings.create', 'savings.update', 'savings.movement', 'savings.delete',
  'investment.create', 'investment.update', 'investment.delete',
  'goal.create', 'goal.update', 'goal.add_milestones', 'goal.complete_milestone', 'goal.delete',
  'habit.create', 'habit.update', 'habit.complete', 'habit.delete',
  'activity.create', 'activity.update', 'activity.log', 'activity.delete',
  'notification.read', 'settings.update',
] as const;

export type AiOperationType = typeof AI_OPERATION_TYPES[number];
export const AI_ACTIVE_OPERATION_TYPES = AI_OPERATION_TYPES.filter(type => !type.startsWith('note.'));
export type AiOperationGroup = 'tasks' | 'calendar' | 'notes' | 'journal' | 'finance' | 'development' | 'notifications' | 'settings';
export type AiOperationField = 'target' | 'title' | 'name' | 'description' | 'content' | 'date' | 'start' | 'end' | 'dueDate' | 'deadline' | 'priority' | 'status' | 'category' | 'assignee' | 'estimatedHours' | 'steps' | 'milestones' | 'milestone' | 'completed' | 'frequency' | 'unit' | 'targetPerDay' | 'value' | 'note' | 'mood' | 'weight' | 'sleepHours' | 'locked' | 'pinned' | 'allDay' | 'amount' | 'limit' | 'targetAmount' | 'period' | 'startDate' | 'kind' | 'person' | 'direction' | 'createTransaction' | 'quantity' | 'avgPrice' | 'currentPrice' | 'principal' | 'annualRate' | 'maturityDate' | 'termMonths' | 'interestReceived' | 'institution' | 'tags' | 'taskRef' | 'theme' | 'language' | 'currency' | 'fiscalYearStart';
export interface AiOperation {
  type: AiOperationType; target?: string; title?: string; name?: string; description?: string; content?: string;
  date?: string; start?: string; end?: string; dueDate?: string; deadline?: string; priority?: 'low' | 'medium' | 'high' | 'urgent'; status?: 'todo' | 'in_progress' | 'review' | 'done'; category?: string; assignee?: string; estimatedHours?: number;
  steps?: string[]; milestones?: string[]; milestone?: string; completed?: boolean; frequency?: 'daily' | 'weekly'; unit?: string; targetPerDay?: number; value?: number; note?: string; mood?: number | null; weight?: number; sleepHours?: number; locked?: boolean; pinned?: boolean; allDay?: boolean;
  amount?: number; limit?: number; targetAmount?: number; period?: 'week' | 'month'; startDate?: string; kind?: 'income' | 'expense' | 'transfer' | 'owe' | 'owed' | InvestmentType; person?: string; direction?: 'deposit' | 'withdraw'; createTransaction?: boolean; quantity?: number; avgPrice?: number; currentPrice?: number; principal?: number; annualRate?: number; maturityDate?: string; termMonths?: number; interestReceived?: number; institution?: string; tags?: string[]; taskRef?: string;
  theme?: 'light' | 'dark'; language?: 'vi' | 'en' | 'zh'; currency?: string; fiscalYearStart?: number;
}
export interface AiChatOperations { reply: string; operations: AiOperation[] }

export const AI_OPERATION_GROUPS: Record<AiOperationGroup, { label: string; description: string }> = {
  tasks: { label: 'Công việc', description: 'Tạo, sửa, thêm bước, hoàn thành hoặc xóa một công việc.' },
  calendar: { label: 'Lịch & sự kiện', description: 'Tạo, sửa, dời hoặc xóa một sự kiện; kiểm tra trùng trước khi lưu.' },
  notes: { label: 'Ghi chú', description: 'Tạo, thêm nội dung, sửa hoặc xóa một ghi chú.' },
  development: { label: 'Phát triển bản thân', description: 'Mục tiêu, mốc, thói quen và hoạt động.' },
  journal: { label: 'Nhật ký', description: 'Tạo, thêm, sửa hoặc xóa nhật ký khi bạn yêu cầu rõ.' },
  finance: { label: 'Tài chính', description: 'Giao dịch, ngân sách, nợ, quỹ và dữ liệu đầu tư; không chuyển tiền thực tế.' },
  notifications: { label: 'Thông báo', description: 'Đánh dấu một thông báo đã đọc; không gửi email hoặc push.' },
  settings: { label: 'Cài đặt an toàn', description: 'Chỉ giao diện, ngôn ngữ, tiền tệ và tháng bắt đầu năm tài chính.' },
};

const group = (type: AiOperationType): AiOperationGroup => {
  const prefix = type.split('.')[0];
  if (prefix === 'task') return 'tasks'; if (prefix === 'event') return 'calendar'; if (prefix === 'note') return 'notes'; if (prefix === 'journal') return 'journal';
  if (['transaction', 'budget', 'debt', 'savings', 'investment'].includes(prefix)) return 'finance';
  if (['goal', 'habit', 'activity'].includes(prefix)) return 'development'; if (prefix === 'notification') return 'notifications'; return 'settings';
};
export const aiOperationGroup = group;
export const aiOperationSensitive = (operation: AiOperation): boolean => group(operation.type) === 'finance' || group(operation.type) === 'journal' || group(operation.type) === 'settings' || operation.type.endsWith('.delete');
export const aiOperationDestructive = (operation: AiOperation): boolean => operation.type.endsWith('.delete') || (operation.type === 'journal.update' && operation.locked === false);

export const AI_OPERATION_LABELS: Record<AiOperationType, string> = {
  'task.create': 'Tạo công việc', 'task.update': 'Sửa công việc', 'task.add_steps': 'Thêm bước nhỏ', 'task.complete': 'Đánh dấu công việc', 'task.delete': 'Xóa công việc',
  'event.create': 'Tạo sự kiện', 'event.update': 'Sửa / dời sự kiện', 'event.delete': 'Xóa sự kiện',
  'note.create': 'Tạo ghi chú', 'note.update': 'Sửa ghi chú', 'note.append': 'Thêm vào ghi chú', 'note.delete': 'Xóa ghi chú',
  'journal.create': 'Tạo nhật ký', 'journal.update': 'Sửa nhật ký', 'journal.append': 'Thêm vào nhật ký', 'journal.delete': 'Xóa nhật ký',
  'transaction.create': 'Ghi giao dịch', 'transaction.update': 'Sửa giao dịch', 'transaction.delete': 'Xóa giao dịch',
  'budget.create': 'Tạo ngân sách', 'budget.update': 'Sửa ngân sách', 'budget.delete': 'Xóa ngân sách',
  'debt.create': 'Tạo khoản nợ', 'debt.update': 'Sửa khoản nợ', 'debt.payment': 'Ghi thanh toán / thu nợ', 'debt.delete': 'Xóa khoản nợ',
  'savings.create': 'Tạo quỹ tiết kiệm', 'savings.update': 'Sửa quỹ tiết kiệm', 'savings.movement': 'Ghi nạp / rút quỹ', 'savings.delete': 'Xóa quỹ tiết kiệm',
  'investment.create': 'Thêm tài sản đầu tư', 'investment.update': 'Sửa tài sản / giá đầu tư', 'investment.delete': 'Xóa tài sản đầu tư',
  'goal.create': 'Tạo mục tiêu', 'goal.update': 'Sửa mục tiêu', 'goal.add_milestones': 'Thêm mốc mục tiêu', 'goal.complete_milestone': 'Đánh dấu mốc mục tiêu', 'goal.delete': 'Xóa mục tiêu',
  'habit.create': 'Tạo thói quen', 'habit.update': 'Sửa thói quen', 'habit.complete': 'Đánh dấu thói quen', 'habit.delete': 'Xóa thói quen',
  'activity.create': 'Tạo hoạt động', 'activity.update': 'Sửa hoạt động', 'activity.log': 'Ghi nhận hoạt động', 'activity.delete': 'Xóa hoạt động',
  'notification.read': 'Đánh dấu thông báo đã đọc', 'settings.update': 'Đổi cài đặt an toàn',
};

export type FieldKind = 'text' | 'textarea' | 'list' | 'date' | 'time' | 'number' | 'boolean' | 'select';
interface FieldDefinition { label: string; kind: FieldKind; options?: readonly string[]; min?: number; max?: number; step?: string; optional?: boolean }
export const AI_OPERATION_FIELDS: Record<AiOperationField, FieldDefinition> = {
  target: { label: 'Mục hiện có (tên hoặc ID)', kind: 'text' }, title: { label: 'Tiêu đề', kind: 'text' }, name: { label: 'Tên', kind: 'text' }, description: { label: 'Mô tả', kind: 'textarea' }, content: { label: 'Nội dung', kind: 'textarea' }, date: { label: 'Ngày', kind: 'date' }, start: { label: 'Giờ bắt đầu', kind: 'time' }, end: { label: 'Giờ kết thúc', kind: 'time' }, dueDate: { label: 'Hạn công việc', kind: 'date' }, deadline: { label: 'Hạn', kind: 'date' }, priority: { label: 'Ưu tiên', kind: 'select', options: ['low', 'medium', 'high', 'urgent'] }, status: { label: 'Trạng thái', kind: 'select', options: ['todo', 'in_progress', 'review', 'done'] }, category: { label: 'Danh mục', kind: 'text' }, assignee: { label: 'Người phụ trách', kind: 'text' }, estimatedHours: { label: 'Ước lượng (giờ)', kind: 'number', min: 0, step: '0.25' }, steps: { label: 'Bước nhỏ (mỗi dòng một bước)', kind: 'list' }, milestones: { label: 'Mốc (mỗi dòng một mốc)', kind: 'list' }, milestone: { label: 'Tên mốc', kind: 'text' }, completed: { label: 'Đánh dấu hoàn thành', kind: 'boolean' }, frequency: { label: 'Tần suất', kind: 'select', options: ['daily', 'weekly'] }, unit: { label: 'Đơn vị', kind: 'text' }, targetPerDay: { label: 'Mục tiêu mỗi ngày', kind: 'number', min: 0, step: 'any' }, value: { label: 'Giá trị ghi nhận', kind: 'number', min: 0, step: 'any' }, note: { label: 'Ghi chú', kind: 'textarea' }, mood: { label: 'Tâm trạng (1–5)', kind: 'number', min: 1, max: 5, step: '1' }, weight: { label: 'Cân nặng', kind: 'number', min: 0, step: '0.01' }, sleepHours: { label: 'Giờ ngủ', kind: 'number', min: 0, max: 24, step: '0.25' }, locked: { label: 'Khóa nhật ký', kind: 'boolean' }, pinned: { label: 'Ghim ghi chú', kind: 'boolean' }, allDay: { label: 'Sự kiện cả ngày', kind: 'boolean' }, amount: { label: 'Số tiền', kind: 'number', min: 0.01, step: '0.01' }, limit: { label: 'Hạn mức', kind: 'number', min: 0.01, step: '0.01' }, targetAmount: { label: 'Mục tiêu tiền', kind: 'number', min: 0.01, step: '0.01' }, period: { label: 'Chu kỳ', kind: 'select', options: ['week', 'month'] }, startDate: { label: 'Ngày bắt đầu', kind: 'date' }, kind: { label: 'Loại', kind: 'select' }, person: { label: 'Người liên quan', kind: 'text' }, direction: { label: 'Hướng chuyển', kind: 'select', options: ['deposit', 'withdraw'] }, createTransaction: { label: 'Tạo giao dịch liên kết', kind: 'boolean' }, quantity: { label: 'Số lượng', kind: 'number', min: 0, max: 999999999999, step: 'any' }, avgPrice: { label: 'Giá vốn trung bình', kind: 'number', min: 0, max: 999999999999, step: 'any' }, currentPrice: { label: 'Giá hiện tại', kind: 'number', min: 0, max: 999999999999, step: 'any' }, principal: { label: 'Tiền gửi / gốc (₫)', kind: 'number', min: 0, max: 1e15, step: '0.01' }, annualRate: { label: 'Lãi suất năm (%)', kind: 'number', min: 0, max: 100, step: '0.001' }, maturityDate: { label: 'Ngày đáo hạn', kind: 'date' }, termMonths: { label: 'Kỳ hạn (tháng)', kind: 'number', min: 1, max: 120, step: '1' }, interestReceived: { label: 'Lãi đã nhận (tổng cộng, ₫)', kind: 'number', min: 0, max: 1e15, step: '0.01' }, institution: { label: 'Ngân hàng / tổ chức', kind: 'text' }, tags: { label: 'Thẻ (mỗi dòng một thẻ)', kind: 'list' }, taskRef: { label: 'Liên kết công việc (tên hoặc ID)', kind: 'text' }, theme: { label: 'Giao diện', kind: 'select', options: ['light', 'dark'] }, language: { label: 'Ngôn ngữ', kind: 'select', options: ['vi', 'en', 'zh'] }, currency: { label: 'Tiền tệ', kind: 'select', options: ['VND', 'USD', 'EUR', 'JPY', 'CNY', 'KRW'] }, fiscalYearStart: { label: 'Tháng bắt đầu năm tài chính', kind: 'number', min: 1, max: 12, step: '1' },
};

export const AI_OPERATION_FIELD_OPTIONS: Record<string, string> = { low: 'Thấp', medium: 'Trung bình', high: 'Cao', urgent: 'Khẩn cấp', todo: 'Cần làm', in_progress: 'Đang làm', review: 'Chờ duyệt', done: 'Hoàn thành', daily: 'Hằng ngày', weekly: 'Hằng tuần', week: 'Hằng tuần', month: 'Hằng tháng', income: 'Thu', expense: 'Chi', transfer: 'Chuyển khoản nội bộ', owe: 'Tôi nợ', owed: 'Người khác nợ tôi', stock: 'Cổ phiếu / Chứng khoán', crypto: 'Crypto', gold: 'Vàng', bond: 'Trái phiếu', fund: 'Chứng chỉ quỹ', deposit: 'Nạp', bank_interest: 'Lãi ngân hàng', other: 'Khác', withdraw: 'Rút', light: 'Sáng', dark: 'Tối', vi: 'Tiếng Việt', en: 'English', zh: '中文' };

const target = ['target'] as const;
const task = ['title', 'description', 'priority', 'dueDate', 'category', 'assignee', 'estimatedHours'] as const;
const event = ['title', 'date', 'start', 'end', 'allDay', 'description', 'taskRef'] as const;
const note = ['title', 'content', 'pinned'] as const;
const journal = ['date', 'content', 'mood', 'weight', 'sleepHours', 'locked'] as const;
const transaction = ['kind', 'amount', 'category', 'description', 'date', 'tags'] as const;
const budget = ['name', 'category', 'limit', 'period', 'startDate'] as const;
const debt = ['kind', 'person', 'amount', 'description', 'dueDate'] as const;
const savings = ['name', 'targetAmount', 'deadline'] as const;
const investment = ['name', 'kind', 'quantity', 'avgPrice', 'currentPrice', 'principal', 'annualRate', 'startDate', 'maturityDate', 'termMonths', 'interestReceived', 'institution'] as const;
const goal = ['title', 'category', 'deadline', 'milestones'] as const;
const habit = ['name', 'frequency'] as const;
const activity = ['name', 'unit', 'targetPerDay'] as const;
export const AI_OPERATION_FORM_FIELDS: Record<AiOperationType, readonly AiOperationField[]> = {
  'task.create': [...task, 'steps'], 'task.update': [...target, ...task, 'status'], 'task.add_steps': [...target, 'steps'], 'task.complete': [...target, 'completed'], 'task.delete': target,
  'event.create': event, 'event.update': [...target, ...event], 'event.delete': target,
  'note.create': note, 'note.update': [...target, ...note], 'note.append': [...target, 'content'], 'note.delete': target,
  'journal.create': journal, 'journal.update': [...target, ...journal], 'journal.append': [...target, 'content'], 'journal.delete': target,
  'transaction.create': transaction, 'transaction.update': [...target, ...transaction], 'transaction.delete': target,
  'budget.create': budget, 'budget.update': [...target, ...budget], 'budget.delete': target,
  'debt.create': debt, 'debt.update': [...target, ...debt], 'debt.payment': [...target, 'amount', 'date', 'createTransaction'], 'debt.delete': target,
  'savings.create': savings, 'savings.update': [...target, ...savings], 'savings.movement': [...target, 'direction', 'amount', 'date', 'createTransaction'], 'savings.delete': target,
  'investment.create': investment, 'investment.update': [...target, ...investment], 'investment.delete': target,
  'goal.create': goal, 'goal.update': [...target, ...goal], 'goal.add_milestones': [...target, 'milestones'], 'goal.complete_milestone': [...target, 'milestone', 'completed'], 'goal.delete': target,
  'habit.create': habit, 'habit.update': [...target, ...habit], 'habit.complete': [...target, 'date', 'completed'], 'habit.delete': target,
  'activity.create': activity, 'activity.update': [...target, ...activity], 'activity.log': [...target, 'date', 'value', 'note'], 'activity.delete': target,
  'notification.read': target, 'settings.update': ['theme', 'language', 'currency', 'fiscalYearStart'],
};

const stringFields = new Set<AiOperationField>(['target', 'title', 'name', 'description', 'content', 'category', 'assignee', 'milestone', 'unit', 'note', 'person', 'taskRef', 'institution']);
const dateFields = new Set<AiOperationField>(['date', 'dueDate', 'deadline', 'startDate', 'maturityDate']);
const timeFields = new Set<AiOperationField>(['start', 'end']);
const booleanFields = new Set<AiOperationField>(['completed', 'locked', 'pinned', 'createTransaction', 'allDay']);
const listFields = new Set<AiOperationField>(['steps', 'milestones', 'tags']);
const enumFields: Partial<Record<AiOperationField, readonly string[]>> = { priority: ['low', 'medium', 'high', 'urgent'], status: ['todo', 'in_progress', 'review', 'done'], frequency: ['daily', 'weekly'], period: ['week', 'month'], direction: ['deposit', 'withdraw'], theme: ['light', 'dark'], language: ['vi', 'en', 'zh'], currency: ['VND', 'USD', 'EUR', 'JPY', 'CNY', 'KRW'] };
const numberFields = new Set<AiOperationField>(['estimatedHours', 'targetPerDay', 'value', 'mood', 'weight', 'sleepHours', 'amount', 'limit', 'targetAmount', 'quantity', 'avgPrice', 'currentPrice', 'principal', 'annualRate', 'termMonths', 'interestReceived', 'fiscalYearStart']);
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 160): string | undefined => typeof value === 'string' ? value.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max) || undefined : undefined;
const time = (value: unknown): string | undefined => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : undefined;
const titleKey = (value: string): string => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');

export function aiOperationKindOptions(type: AiOperationType): readonly string[] {
  if (type.startsWith('transaction.')) return ['income', 'expense', 'transfer'];
  if (type.startsWith('debt.')) return ['owe', 'owed'];
  return INVESTMENT_TYPES;
}

export function normalizeAiOperations(value: unknown): AiOperation[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap(item => {
    if (!object(item) || !AI_ACTIVE_OPERATION_TYPES.includes(item.type as AiOperationType)) return [];
    const type = item.type as AiOperationType;
    const result: Record<string, unknown> = { type };
    for (const field of AI_OPERATION_FORM_FIELDS[type]) {
      const value = item[field];
      if (field === 'mood' && type.startsWith('journal.') && value === null) { result[field] = null; continue; }
      if (value === undefined || value === null || value === '') continue;
      if (stringFields.has(field)) { const parsed = text(value, field === 'content' ? 4000 : field === 'description' || field === 'note' ? 1000 : 160); if (parsed !== undefined) result[field] = parsed; }
      else if (dateFields.has(field)) { if (isAiDate(value)) result[field] = value; }
      else if (timeFields.has(field)) { const parsed = time(value); if (parsed) result[field] = parsed; }
      else if (booleanFields.has(field)) { if (typeof value === 'boolean') result[field] = value; }
      else if (listFields.has(field)) { if (Array.isArray(value)) { const seen = new Set<string>(); const parsed = value.flatMap(entry => { const title = text(entry, 160); if (!title || seen.has(titleKey(title))) return []; seen.add(titleKey(title)); return [title]; }).slice(0, 12); if (parsed.length) result[field] = parsed; } }
      else if (field === 'kind') { if (typeof value === 'string' && aiOperationKindOptions(type).includes(value)) result[field] = value; }
      else if (enumFields[field]) { if (typeof value === 'string' && enumFields[field]!.includes(value)) result[field] = value; }
      else if (numberFields.has(field)) { if (typeof value === 'number' && Number.isFinite(value)) { const min = AI_OPERATION_FIELDS[field].min ?? 0; const max = AI_OPERATION_FIELDS[field].max ?? 1e12; if (value >= min && value <= max && (!['mood', 'fiscalYearStart', 'termMonths'].includes(field) || Number.isInteger(value))) result[field] = value; } }
    }
    if (type.startsWith('investment.') && typeof result.startDate === 'string' && typeof result.termMonths === 'number' && !result.maturityDate) { const maturity = investmentMaturityDate(result.startDate, result.termMonths); if (maturity) result.maturityDate = maturity; }
    return [result as unknown as AiOperation];
  });
}

export function parseAiChatOperations(raw: string): AiChatOperations | null {
  try {
    const value: unknown = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
    if (!object(value) || typeof value.reply !== 'string' || !value.reply.trim()) return null;
    if (!Array.isArray(value.operations)) return null;
    if (Array.isArray(value.operations) && value.operations.some(item => !object(item) || !AI_ACTIVE_OPERATION_TYPES.includes(item.type as AiOperationType))) return null;
    return { reply: value.reply.trim(), operations: normalizeAiOperations(value.operations) };
  } catch { return null; }
}

export function aiOperationTitle(operation: AiOperation): string {
  return operation.title || operation.name || operation.person || operation.target || (operation.type === 'journal.create' ? operation.date || 'Nhật ký mới' : operation.type === 'settings.update' ? 'Cài đặt tài khoản' : AI_OPERATION_LABELS[operation.type]);
}

export function aiOperationValidation(operation: AiOperation): string | null {
  if (!AI_ACTIVE_OPERATION_TYPES.includes(operation.type)) return 'Thao tác không được hỗ trợ.';
  const [module, action] = operation.type.split('.');
  if (action !== 'create' && operation.type !== 'settings.update' && !operation.target?.trim()) return 'Hãy chỉ rõ mục hiện có bằng tên hoặc ID.';
  if (module === 'task' && action === 'create' && !operation.title?.trim()) return 'Nhập tiêu đề công việc.';
  if (module === 'task' && action === 'add_steps' && !operation.steps?.length) return 'Nhập ít nhất một bước nhỏ.';
  if (module === 'event' && action === 'create') {
    if (!operation.title?.trim()) return 'Nhập tên sự kiện.';
    if (!operation.date) return 'Chọn ngày sự kiện.';
    if (!operation.allDay && (!operation.start || !operation.end)) return 'Chọn giờ bắt đầu và kết thúc, hoặc đánh dấu cả ngày.';
  }
  if (module === 'event' && operation.start && operation.end && operation.end <= operation.start) return 'Giờ kết thúc phải sau giờ bắt đầu.';
  if (module === 'note' && action === 'create' && !operation.title?.trim()) return 'Nhập tiêu đề ghi chú.';
  if (module === 'note' && action === 'append' && !operation.content?.trim()) return 'Nhập nội dung cần thêm.';
  if (module === 'journal' && action === 'create' && !operation.date) return 'Chọn ngày nhật ký.';
  if (module === 'journal' && action === 'append' && !operation.content?.trim()) return 'Nhập nội dung cần thêm.';
  if (module === 'transaction' && action === 'create' && (!operation.kind || operation.amount === undefined || !operation.category?.trim() || !operation.date)) return 'Nhập loại, số tiền, danh mục và ngày giao dịch.';
  if (module === 'budget' && action === 'create' && (!operation.name?.trim() || operation.limit === undefined || !operation.period || !operation.startDate)) return 'Nhập tên, hạn mức, chu kỳ và ngày bắt đầu ngân sách.';
  if (module === 'debt' && action === 'create' && (!operation.kind || !operation.person?.trim() || operation.amount === undefined)) return 'Nhập loại nợ, người liên quan và số tiền.';
  if (module === 'debt' && action === 'payment' && (operation.amount === undefined || !operation.date)) return 'Nhập số tiền và ngày thanh toán/thu nợ.';
  if (module === 'savings' && action === 'create' && (!operation.name?.trim() || operation.targetAmount === undefined)) return 'Nhập tên và mục tiêu tiền của quỹ.';
  if (module === 'savings' && action === 'movement' && (!operation.direction || operation.amount === undefined || !operation.date)) return 'Nhập hướng chuyển, số tiền và ngày nạp/rút.';
  if (module === 'investment' && action === 'create') {
    if (!operation.name?.trim() || !operation.kind) return 'Nhập tên và loại tài sản.';
    if (isInterestInvestment(operation.kind)) {
      const issue = investmentValidation({ type: operation.kind, principal: operation.principal ?? (operation.kind === 'bank_interest' ? 0 : undefined), annualRate: operation.annualRate, startDate: operation.startDate, maturityDate: operation.maturityDate || investmentMaturityDate(operation.startDate, operation.termMonths), termMonths: operation.termMonths, interestReceived: operation.interestReceived, institution: operation.institution });
      if (issue) return issue;
    } else {
      if (operation.quantity === undefined || operation.avgPrice === undefined || operation.currentPrice === undefined) return 'Nhập tên, loại, số lượng, giá vốn và giá hiện tại.';
      if (operation.quantity <= 0) return 'Số lượng phải lớn hơn 0.';
      const issue = investmentValidation({ type: operation.kind, quantity: operation.quantity, avgPrice: operation.avgPrice, currentPrice: operation.currentPrice }); if (issue) return issue;
    }
  }
  if (module === 'goal' && action === 'create' && !operation.title?.trim()) return 'Nhập tiêu đề mục tiêu.';
  if (module === 'goal' && action === 'add_milestones' && !operation.milestones?.length) return 'Nhập ít nhất một mốc.';
  if (module === 'goal' && action === 'complete_milestone' && !operation.milestone?.trim()) return 'Nhập tên mốc cần đánh dấu.';
  if (module === 'habit' && action === 'create' && !operation.name?.trim()) return 'Nhập tên thói quen.';
  if (module === 'habit' && action === 'complete' && !operation.date) return 'Chọn ngày đánh dấu thói quen.';
  if (module === 'activity' && action === 'create' && !operation.name?.trim()) return 'Nhập tên hoạt động.';
  if (module === 'activity' && action === 'log' && (!operation.date || operation.value === undefined)) return 'Nhập ngày và giá trị hoạt động.';
  if (module === 'settings' && !['theme', 'language', 'currency', 'fiscalYearStart'].some(field => operation[field as keyof AiOperation] !== undefined)) return 'Chọn ít nhất một cài đặt an toàn để đổi.';
  if (operation.amount !== undefined && (operation.amount <= 0 || Math.abs(operation.amount * 100 - Math.round(operation.amount * 100)) > 0.000001)) return 'Số tiền phải lớn hơn 0 và tối đa 2 chữ số thập phân.';
  if (operation.limit !== undefined && (operation.limit <= 0 || Math.abs(operation.limit * 100 - Math.round(operation.limit * 100)) > 0.000001)) return 'Hạn mức phải lớn hơn 0 và tối đa 2 chữ số thập phân.';
  if (operation.targetAmount !== undefined && (operation.targetAmount <= 0 || Math.abs(operation.targetAmount * 100 - Math.round(operation.targetAmount * 100)) > 0.000001)) return 'Mục tiêu tiền phải lớn hơn 0 và tối đa 2 chữ số thập phân.';
  for (const field of AI_OPERATION_FORM_FIELDS[operation.type]) {
    const value = operation[field]; const definition = AI_OPERATION_FIELDS[field];
    if (value === undefined || (field === 'mood' && value === null)) continue;
    if (definition.kind === 'number' && (typeof value !== 'number' || !Number.isFinite(value) || value < (definition.min ?? 0) || value > (definition.max ?? 1e12) || (['mood', 'fiscalYearStart', 'termMonths'].includes(field) && !Number.isInteger(value)))) return `${definition.label}: giá trị không hợp lệ.`;
    if (definition.kind === 'date' && !isAiDate(value)) return `${definition.label}: ngày không hợp lệ.`;
    if (definition.kind === 'time' && !time(value)) return `${definition.label}: giờ không hợp lệ.`;
    if (definition.kind === 'select') { const options = field === 'kind' ? aiOperationKindOptions(operation.type) : definition.options || []; if (typeof value !== 'string' || !options.includes(value)) return `${definition.label}: lựa chọn không hợp lệ.`; }
  }
  return null;
}

const folded = (value: string): string => value.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
const noOperations = (value: string): boolean => /(?:chi (?:goi y|phan tich|tom tat)|chi de xuat(?:\s+(?:tao|them|luu|sua|xoa|ghi|danh dau|cong viec|ke hoach)\b|[.!?]*$)|khong (?:can |tu |muon |muon tu )?(?:tao|them|luu|sua|dat|xoa|ghi|danh dau)|dung (?:tu )?(?:tao|them|luu|sua|dat|xoa|ghi)|do not (?:create|save|add|update|delete)|don.t (?:create|save|add|update|delete)|no need to (?:create|save|add|update|delete)|(?:only|just) (?:suggest|analy[sz]e|summarize))/.test(value);
const planningIntent = (value: string): boolean => /(?:\b(?:lap|len|xay dung|viet|soan|thiet lap|lam) (?:cho (?:toi|minh) )?(?:mot |cac )?ke hoach\b|\bke hoach (?:ngay|hom nay|cho hom nay|cho ngay|tuan|thang|cho tuan|cho thang|cong viec|ca nhan|hoc tap|du an|cuoc song)\b|^ke hoach[.!?]*$|\bsap xep (?:lich|cong viec|ke hoach)\b|\b(?:chia (?:nho|thanh)|phan chia|chia) (?:(?:cac|mot|moi) )?(?:buoc|cong viec|ke hoach|muc tieu)\b|\b(?:bien|dua|chuyen) (?:ke hoach|nhung viec|cac viec|chung|no|nay) (?:thanh |vao )?(?:cac )?(?:cong viec|task|to-do)\b|\b(?:daily|today.s|weekly|monthly|personal|work|project|study) plan\b|\bplan (?:my|our|the|a|for|out|this)\b|\b(?:make|create|build|draft|write|help me|need|want|give me) (?:a |the |my )?plan\b|\bplanning (?:for|my|the|this)\b|\b(?:turn|convert) (?:this|the|my|that) plan into (?:tasks|to-do|action items)\b|^(?:plan|planning)[.!?]*$|\b(?:to-do list|action items|roadmap)\b)/.test(value);
const operationIntent = (value: string): boolean => /\b(?:tao|them|luu|sua|cap nhat|dat lich|dat su kien|len lich|danh dau|hoan thanh|ghi nhan|ghi chi|ghi thu|ghi lai|ghi vao|nap|rut|tra no|thu no|xoa|doi|chuyen|ghim|bo ghim|create|add|save|update|edit|delete|schedule|mark|record|complete)\b/.test(value);

export function wantsAiOperations(value: string, previous: readonly { role: string; content: string }[] = []): boolean {
  const text = folded(value);
  if (noOperations(text)) return false;
  if (operationIntent(text)) return true;
  if (/^(?:tom tat|giai thich|dich|thoi tiet|tin tuc|xin chao|cam on|summari[sz]e|explain|translate|weather|hello|thanks)\b/.test(text.trim())) return false;
  if (planningIntent(text)) return true;
  const recent = previous.slice(-8);
  const assistant = [...recent].reverse().find(item => item.role === 'assistant');
  const planning = [...recent].reverse().filter(item => item.role === 'user').some(item => { const content = folded(item.content); return !noOperations(content) && planningIntent(content); });
  const clarification = assistant && /[?？]|\b(?:ban muon|ban co|ban can|ban dang|muc tieu|thoi gian|uu tien|what|which|how|when|would you|could you)\b/i.test(folded(assistant.content));
  const affirmative = /^(?:duoc|ok|oke|yes|sure|dong y|lam di|hay lam|tiep tuc|go ahead)\b|\b(?:ke hoach (?:nay|do|vua|tren)|nhung viec (?:do|nay)|cac buoc (?:do|nay)|that plan|those tasks)\b/.test(text);
  return Boolean(planning && assistant && (clarification || affirmative));
}

export function aiOperationInstruction(today: string, time?: string): string {
  const fields = Object.entries(AI_OPERATION_FORM_FIELDS).filter(([type]) => AI_ACTIVE_OPERATION_TYPES.includes(type as AiOperationType)).map(([type, fields]) => `${type}: ${fields.join(', ')}`).join('\n');
  return `Bạn đang hỗ trợ thao tác Life OS. Trả JSON hợp lệ duy nhất, không markdown: {"reply":"...","operations":[]}. reply ngắn gọn bằng tiếng Việt trừ khi người dùng chọn ngôn ngữ khác. operations chỉ chứa đề xuất có cấu trúc, không tự thực hiện hoặc tuyên bố đã lưu. Không dùng SQL, không tạo mã, không gọi công cụ. Mọi thao tác chỉ được lưu sau khi người dùng xác nhận trong ứng dụng. Nếu người dùng chỉ gợi ý hoặc phân tích, không tự ghi; nếu họ nói không tạo/lưu hoặc chỉ đề xuất mà không muốn lưu, operations phải rỗng. Khi họ yêu cầu lập kế hoạch hoặc biến kế hoạch thành công việc, nếu đã có đủ thông tin thì luôn đề xuất task.create cho từng công việc cụ thể, có thể thực hiện, kèm steps ngắn khi hữu ích; không chỉ trả danh sách trong reply. Nếu kế hoạch còn mơ hồ, hỏi tối đa 2 câu cần thiết và trả operations rỗng cho đến khi có đủ thông tin. Trong reply, nói rõ họ có thể sửa, bỏ chọn và bấm xác nhận để lưu công việc; không tuyên bố đã lưu. Nếu thiếu dữ liệu bắt buộc (ví dụ số tiền, ngày, giờ, mục cần sửa), hỏi trong reply và không tạo thao tác thiếu dữ liệu. Không bịa dữ liệu cá nhân, số tiền, hạn nợ, tiến độ, lịch bận hoặc ngày. Nếu không có dữ liệu cá nhân được cấp quyền, không giả định đã biết công việc/lịch hiện có. Hôm nay ở Việt Nam (Asia/Ho_Chi_Minh): ${today}${time ? `; giờ hiện tại ${time}` : ''}. Nếu người dùng nói hôm nay/ngày mai, dùng ngày tương ứng cho công việc; nếu không nói ngày cho công việc chung thì có thể bỏ dueDate, không bịa hạn. Với kế hoạch tuần/tháng hoặc nhiều tuần, có thể dùng ngày trong khoảng người dùng nêu nếu đủ thông tin, tối đa 10 công việc; nếu lập kế hoạch ngày, tối đa 5 công việc ưu tiên. Mỗi công việc có steps cụ thể khi có ích; không biến mọi bước thành công việc riêng nếu chúng thuộc cùng đầu việc. Chỉ đề xuất event.create nếu người dùng muốn đặt lịch hoặc yêu cầu tạo kế hoạch kèm lịch; sự kiện cần ngày/giờ rõ, nếu thiếu thì hỏi, không bịa. Không đề xuất giờ đã qua trong hôm nay trừ khi người dùng yêu cầu rõ. Đặt taskRef bằng đúng title của task.create cùng phản hồi để liên kết sự kiện. Khi sửa mục hiện có, target phải là tên chính xác hoặc ID có trong dữ liệu; nếu không chắc hoặc nhiều mục cùng tên, hỏi lại; không tự chọn. Với nhật ký, target là ngày YYYY-MM-DD hoặc ID; không tự mở khóa, sửa/xóa nhật ký khóa hoặc gửi nội dung khóa nếu chưa có quyền. Với giao dịch, target là ID hoặc mô tả chính xác nếu có. Không tự chuyển tiền, đặt lệnh, mua/bán đầu tư, gửi email/push, đổi email/mật khẩu hoặc xóa hàng loạt. Nếu người dùng yêu cầu chuyển tiền thực tế, đặt lệnh, mua/bán đầu tư, gửi email/push hoặc xóa hàng loạt, giải thích không hỗ trợ và trả operations rỗng; chỉ ghi giao dịch nội bộ khi họ yêu cầu rõ ghi nhận trong ứng dụng. Chỉ đề xuất xóa một mục khi người dùng chỉ rõ; không đề xuất nhiều mục xóa cùng lúc. Với nợ/quỹ, createTransaction mặc định false trừ khi người dùng yêu cầu rõ tạo giao dịch liên kết. Với settings.update chỉ dùng theme, language, currency, fiscalYearStart; không đổi quyền AI. Các loại và trường được phép (chỉ dùng trường phù hợp):\n${fields}\nkind cho giao dịch: income, expense, transfer; cho nợ: owe, owed; cho đầu tư: stock, crypto, gold, bond, fund, deposit, bank_interest, other. Với deposit nhập principal, annualRate, startDate và maturityDate hoặc termMonths; bank_interest có thể chỉ ghi interestReceived nếu không có gốc/lãi suất. Mỗi thao tác phải có type hợp lệ; không thêm trường ngoài danh sách.`;
}

const fieldSchema = (field: AiOperationField): Record<string, unknown> => {
  const definition = AI_OPERATION_FIELDS[field];
  if (definition.kind === 'list') return { type: 'ARRAY', items: { type: 'STRING' } };
  if (definition.kind === 'number') return { type: 'NUMBER' };
  if (definition.kind === 'boolean') return { type: 'BOOLEAN' };
  if (field === 'kind') return { type: 'STRING', enum: ['income', 'expense', 'transfer', 'owe', 'owed', ...INVESTMENT_TYPES] };
  return { type: 'STRING', ...(definition.options ? { enum: definition.options } : {}) };
};
const activeFields = new Set(AI_ACTIVE_OPERATION_TYPES.flatMap(type => AI_OPERATION_FORM_FIELDS[type]));
export const AI_CHAT_OPERATIONS_SCHEMA = {
  type: 'OBJECT', properties: { reply: { type: 'STRING' }, operations: { type: 'ARRAY', items: { type: 'OBJECT', properties: { type: { type: 'STRING', enum: AI_ACTIVE_OPERATION_TYPES }, ...Object.fromEntries([...activeFields].map(field => [field, fieldSchema(field)])) }, required: ['type'] } } }, required: ['reply', 'operations'],
} as const;
