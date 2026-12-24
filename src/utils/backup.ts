import { getLocalDateString } from './date';
import { validateAiPreferences, type AiPreferences } from '../../shared/ai-settings';
import { investmentValidation, isInterestInvestment } from '../../shared/investments';

export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
export const BACKUP_TABLES = ['savings_goals', 'debts', 'savings_movements', 'debt_payments', 'transactions', 'budgets', 'investments', 'tasks', 'events', 'goals', 'habits', 'notes', 'journal', 'notifications', 'activities'] as const;
export type BackupTable = typeof BACKUP_TABLES[number];
export type BackupRecord = Record<string, unknown>;
export type BackupData = Partial<Record<BackupTable, BackupRecord[]>>;

export const BACKUP_LABELS: Record<BackupTable, string> = {
  savings_goals: 'Quỹ tiết kiệm', debts: 'Khoản nợ', savings_movements: 'Lịch sử quỹ', debt_payments: 'Lịch sử nợ', transactions: 'Giao dịch', budgets: 'Ngân sách', investments: 'Đầu tư', tasks: 'Công việc', events: 'Sự kiện', goals: 'Mục tiêu', habits: 'Thói quen', notes: 'Ghi chú', journal: 'Nhật ký', notifications: 'Thông báo', activities: 'Hoạt động',
};

export interface BackupProfile {
  full_name?: string;
  avatar?: number;
  notifications?: { email?: boolean; push?: boolean; reminders?: boolean };
  settings?: { theme?: 'light' | 'dark'; language?: 'vi' | 'en' | 'zh'; currency?: string; fiscalYearStart?: number; ai?: AiPreferences };
}

export interface BackupFile {
  app: 'lifeos';
  version: 1;
  exportedAt?: string;
  data: BackupData;
  profile?: BackupProfile;
}

export interface ParsedBackup {
  backup: BackupFile;
  counts: Partial<Record<BackupTable, number>>;
  total: number;
  legacy: boolean;
  warnings: string[];
}

export interface BackupImportResult {
  inserted: Partial<Record<BackupTable, number>>;
  skipped: Partial<Record<BackupTable, number>>;
  totalInserted: number;
  totalSkipped: number;
  profileRestored: boolean;
}

const legacyKeys: Record<string, BackupTable> = {
  app_transactions: 'transactions', app_budgets: 'budgets', app_debts: 'debts', app_investments: 'investments', app_savings_goals: 'savings_goals', app_tasks: 'tasks', app_events: 'events', app_goals: 'goals', app_habits: 'habits', app_notes: 'notes', app_journal: 'journal', app_notifications: 'notifications', app_activities: 'activities',
};

const fields: Record<BackupTable, string[]> = {
  transactions: ['id', 'type', 'amount', 'category', 'description', 'date', 'transaction_time', 'tags', 'created_at', 'transfer_direction', 'savings_movement_id', 'debt_payment_id'],
  budgets: ['id', 'name', 'category', 'limit', 'spent', 'period', 'start_date', 'created_at'],
  debts: ['id', 'type', 'amount', 'person', 'description', 'due_date', 'completed', 'paid_amount', 'created_at'],
  investments: ['id', 'name', 'type', 'quantity', 'buy_price', 'current_price', 'principal', 'annual_rate', 'start_date', 'maturity_date', 'term_months', 'interest_received', 'institution', 'created_at'],
  savings_goals: ['id', 'name', 'icon', 'color', 'target', 'current', 'deadline', 'created_at'],
  tasks: ['id', 'title', 'description', 'priority', 'status', 'assignee', 'category', 'due_date', 'estimated_hours', 'completed', 'completed_at', 'subtasks', 'created_at'],
  events: ['id', 'title', 'description', 'date', 'end_date', 'start_time', 'end_time', 'color', 'recurring', 'task_id', 'created_at'],
  goals: ['id', 'title', 'category', 'deadline', 'milestones', 'created_at'],
  habits: ['id', 'name', 'icon', 'color', 'frequency', 'streak', 'completed_dates', 'created_at'],
  notes: ['id', 'title', 'content', 'color', 'pinned', 'created_at', 'updated_at'],
  journal: ['id', 'date', 'content', 'mood', 'weight', 'sleep_hours', 'completed_habits', 'images', 'audio_url', 'is_private', 'created_at'],
  notifications: ['id', 'type', 'title', 'message', 'read', 'created_at'],
  activities: ['id', 'name', 'icon', 'color', 'unit', 'target', 'logs', 'created_at'],
  savings_movements: ['id', 'goal_id', 'direction', 'amount', 'date', 'created_at'],
  debt_payments: ['id', 'debt_id', 'amount', 'date', 'created_at'],
};

const aliases: Record<string, string> = {
  dueDate: 'due_date', startDate: 'start_date', endDate: 'end_date', createdAt: 'created_at', updatedAt: 'updated_at', completedAt: 'completed_at', completedDates: 'completed_dates', sleepHours: 'sleep_hours', completedHabits: 'completed_habits', estimatedHours: 'estimated_hours', currentPrice: 'current_price', annualRate: 'annual_rate', maturityDate: 'maturity_date', termMonths: 'term_months', interestReceived: 'interest_received', transferDirection: 'transfer_direction', savingsMovementId: 'savings_movement_id', debtPaymentId: 'debt_payment_id', goalId: 'goal_id', debtId: 'debt_id', paidAmount: 'paid_amount', taskId: 'task_id', avgPrice: 'buy_price', targetPerDay: 'target', attachments: 'images', locked: 'is_private', startTime: 'start_time', endTime: 'end_time', time: 'transaction_time', transactionTime: 'transaction_time',
};

const numericFields = new Set(['amount', 'limit', 'spent', 'quantity', 'buy_price', 'current_price', 'principal', 'annual_rate', 'term_months', 'interest_received', 'target', 'current', 'estimated_hours', 'weight', 'sleep_hours', 'paid_amount', 'streak', 'mood']);
const dateFields = new Set(['date', 'due_date', 'deadline', 'start_date', 'end_date', 'maturity_date']);
const timestampFields = new Set(['created_at', 'updated_at', 'completed_at']);
const arrayFields = new Set(['tags', 'completed_dates', 'completed_habits', 'images', 'subtasks', 'milestones', 'logs']);
const booleanFields = new Set(['completed', 'pinned', 'read', 'is_private']);
const requiredFields: Record<BackupTable, string[]> = {
  transactions: ['type', 'amount', 'category', 'date'], budgets: ['name', 'category', 'limit', 'period', 'start_date'], debts: ['type', 'amount', 'person'], investments: ['name', 'type', 'quantity', 'buy_price', 'current_price'], savings_goals: ['name', 'target'], tasks: ['title'], events: ['title', 'date'], goals: ['title'], habits: ['name'], notes: ['title'], journal: ['date'], notifications: ['title'], activities: ['name'], savings_movements: ['goal_id', 'direction', 'amount', 'date'], debt_payments: ['debt_id', 'amount', 'date'],
};
const optionalDateFields = new Set(['due_date', 'deadline', 'end_date', 'start_date', 'maturity_date']);
const textFields = new Set(['type', 'category', 'description', 'name', 'person', 'icon', 'color', 'title', 'priority', 'status', 'assignee', 'recurring', 'task_id', 'content', 'unit', 'message', 'direction', 'goal_id', 'debt_id', 'transfer_direction', 'savings_movement_id', 'debt_payment_id', 'audio_url', 'frequency', 'period', 'institution']);

function fail(message: string): never { throw new Error(message); }
function isObject(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1) return false;
  const date = new Date(0); date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
function timestamp(value: string): string {
  if (validDate(value)) return `${value}T00:00:00+07:00`;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value) || Number.isNaN(new Date(value).getTime())) fail('Bản sao lưu chứa mốc thời gian không hợp lệ.');
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}+07:00`;
}

function normalizeProfile(value: unknown): BackupProfile | undefined {
  if (value === null || value === undefined) return undefined;
  if (!isObject(value)) fail('Hồ sơ trong bản sao lưu không hợp lệ.');
  const profile: BackupProfile = {};
  const name = value.full_name ?? value.name;
  if (name !== undefined) { if (typeof name !== 'string') fail('Tên hồ sơ không hợp lệ.'); profile.full_name = name; }
  if (value.avatar !== undefined && value.avatar !== null) { if (!Number.isInteger(value.avatar) || Number(value.avatar) < 0 || Number(value.avatar) > 5) fail('Avatar hồ sơ không hợp lệ.'); profile.avatar = Number(value.avatar); }
  if (value.notifications !== undefined && value.notifications !== null) {
    if (!isObject(value.notifications)) fail('Cài đặt thông báo không hợp lệ.');
    profile.notifications = {};
    for (const key of ['email', 'push', 'reminders'] as const) if (value.notifications[key] !== undefined && value.notifications[key] !== null) { if (typeof value.notifications[key] !== 'boolean') fail('Cài đặt thông báo không hợp lệ.'); profile.notifications[key] = value.notifications[key] as boolean; }
    if (Object.keys(profile.notifications).length === 0) delete profile.notifications;
  }
  if (value.settings !== undefined && value.settings !== null) {
    if (!isObject(value.settings)) fail('Cài đặt hồ sơ không hợp lệ.');
    const settings = value.settings;
    profile.settings = {};
    if (settings.theme !== undefined && settings.theme !== null) { if (settings.theme !== 'light' && settings.theme !== 'dark') fail('Giao diện không hợp lệ.'); profile.settings.theme = settings.theme; }
    if (settings.language !== undefined && settings.language !== null) { if (!['vi', 'en', 'zh'].includes(String(settings.language))) fail('Ngôn ngữ không hợp lệ.'); profile.settings.language = settings.language as 'vi' | 'en' | 'zh'; }
    if (settings.currency !== undefined && settings.currency !== null) { if (typeof settings.currency !== 'string' || settings.currency.length > 10) fail('Tiền tệ không hợp lệ.'); profile.settings.currency = settings.currency; }
    if (settings.fiscalYearStart !== undefined && settings.fiscalYearStart !== null) { if (!Number.isInteger(settings.fiscalYearStart) || Number(settings.fiscalYearStart) < 1 || Number(settings.fiscalYearStart) > 12) fail('Tháng bắt đầu năm tài chính không hợp lệ.'); profile.settings.fiscalYearStart = Number(settings.fiscalYearStart); }
    if (settings.ai !== undefined && settings.ai !== null) { const ai = validateAiPreferences(settings.ai); if (!ai) fail('Cài đặt AI trong bản sao lưu không hợp lệ.'); profile.settings.ai = ai; }
    // aiDataAccess and aiWriteAccess are intentionally not restored: consent must be granted again in the current account.
    if (Object.keys(profile.settings).length === 0) delete profile.settings;
  }
  return Object.keys(profile).length ? profile : undefined;
}

function normalizeRow(table: BackupTable, raw: unknown): BackupRecord {
  if (!isObject(raw)) fail(`Một bản ghi trong ${BACKUP_LABELS[table]} không hợp lệ.`);
  const row: BackupRecord = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'user_id' || key === 'userId' || key === 'isTask') continue;
    const target = aliases[key] || key;
    if (table === 'events' && (target === 'start_date' || target === 'end_date')) {
      if (target === 'end_date' && (value === null || value === '')) continue;
      if (typeof value !== 'string') fail('Ngày sự kiện không hợp lệ.');
      const [date, time] = value.split('T');
      if (target === 'start_date') { row.date = date; if (time) row.start_time = time.slice(0, 8); }
      else { row.end_date = date; if (time) row.end_time = time.slice(0, 8); }
      continue;
    }
    if (fields[table].includes(target)) row[target] = value;
  }
  if (table === 'events' && (row.end_date === undefined || row.end_date === '') && row.date) row.end_date = row.date;
  if (table === 'investments' && isInterestInvestment(String(row.type))) {
    if (row.principal === undefined || row.principal === null) row.principal = row.buy_price ?? 0;
    if (row.quantity === undefined || row.quantity === null) row.quantity = 1;
    if (row.buy_price === undefined || row.buy_price === null) row.buy_price = row.principal;
    if (row.current_price === undefined || row.current_price === null) row.current_price = row.principal;
    if (row.interest_received === undefined || row.interest_received === null) row.interest_received = 0;
  }
  if (row.id === undefined || row.id === null || (typeof row.id !== 'string' && typeof row.id !== 'number')) fail(`Thiếu ID trong ${BACKUP_LABELS[table]}.`);
  row.id = String(row.id).trim();
  if (!row.id || (row.id as string).length > 200) fail(`ID không hợp lệ trong ${BACKUP_LABELS[table]}.`);

  for (const [key, value] of Object.entries(row)) {
    if (value === null || value === undefined) continue;
    if (value === '' && (optionalDateFields.has(key) || timestampFields.has(key) || key === 'start_time' || key === 'end_time' || key === 'transaction_time')) { delete row[key]; continue; }
    if (textFields.has(key) && typeof value !== 'string') fail(`Giá trị văn bản không hợp lệ trong ${BACKUP_LABELS[table]}.`);
    if (numericFields.has(key)) {
      if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) fail(`Giá trị số không hợp lệ trong ${BACKUP_LABELS[table]}.`);
      const number = Number(value);
      if (!Number.isFinite(number)) fail(`Giá trị số không hợp lệ trong ${BACKUP_LABELS[table]}.`);
      row[key] = number;
    }
    if (dateFields.has(key)) {
      if (typeof value !== 'string') fail(`Ngày không hợp lệ trong ${BACKUP_LABELS[table]}.`);
      const date = value.split('T')[0];
      if (!validDate(date)) fail(`Ngày không hợp lệ trong ${BACKUP_LABELS[table]}.`);
      row[key] = date;
    }
    if (timestampFields.has(key)) { if (typeof value !== 'string') fail(`Mốc thời gian không hợp lệ trong ${BACKUP_LABELS[table]}.`); row[key] = timestamp(value); }
    if (arrayFields.has(key) && !Array.isArray(value)) fail(`Danh sách không hợp lệ trong ${BACKUP_LABELS[table]}.`);
    if (booleanFields.has(key) && typeof value !== 'boolean') fail(`Giá trị đúng/sai không hợp lệ trong ${BACKUP_LABELS[table]}.`);
  }
  for (const key of requiredFields[table]) if (row[key] === undefined || row[key] === null || row[key] === '') fail(`Thiếu ${key} trong ${BACKUP_LABELS[table]}.`);
  if (table === 'transactions') {
    if (row.transaction_time !== undefined && row.transaction_time !== null) {
      if (typeof row.transaction_time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(row.transaction_time)) fail('Giờ giao dịch không hợp lệ.');
      if (row.transaction_time.length === 5) row.transaction_time += ':00';
    }
    if (!['income', 'expense', 'transfer'].includes(String(row.type))) fail('Loại giao dịch không hợp lệ.');
    if (typeof row.amount !== 'number' || row.amount <= 0) fail('Số tiền giao dịch phải lớn hơn 0.');
    if (row.transfer_direction !== undefined && row.transfer_direction !== null && !['deposit', 'withdraw', 'debt_payment', 'debt_collection'].includes(String(row.transfer_direction))) fail('Hướng chuyển tiền không hợp lệ.');
    if ((row.savings_movement_id || row.debt_payment_id) && row.type !== 'transfer') fail('Giao dịch liên kết phải là chuyển tiền.');
    if (row.savings_movement_id && row.debt_payment_id) fail('Giao dịch không thể liên kết đồng thời quỹ và nợ.');
  }
  if (table === 'savings_goals') {
    if (row.current === null) row.current = 0;
    if (row.current !== undefined && Number(row.current) < 0) fail('Số dư quỹ không thể âm.');
  }
  if (table === 'debts') {
    if (!['owe', 'owed'].includes(String(row.type))) fail('Loại khoản nợ không hợp lệ.');
    if (typeof row.amount !== 'number' || row.amount <= 0) fail('Số tiền nợ phải lớn hơn 0.');
    if (row.paid_amount === undefined || row.paid_amount === null) row.paid_amount = row.completed === true ? row.amount : 0;
    if (Number(row.paid_amount) < 0 || Number(row.paid_amount) > Number(row.amount)) fail('Số tiền đã thanh toán không hợp lệ.');
  }
  if (table === 'savings_movements' || table === 'debt_payments') {
    if (typeof row.amount !== 'number' || row.amount <= 0) fail('Số tiền lịch sử phải lớn hơn 0.');
    if (table === 'savings_movements' && !['deposit', 'withdraw'].includes(String(row.direction))) fail('Hướng nạp/rút không hợp lệ.');
    if (table === 'savings_movements' && !row.goal_id) fail('Lịch sử quỹ thiếu mã quỹ.');
    if (table === 'debt_payments' && !row.debt_id) fail('Lịch sử nợ thiếu mã khoản nợ.');
  }
  if (table === 'investments') {
    if (isInterestInvestment(String(row.type))) {
      const issue = investmentValidation({ type: String(row.type), principal: row.principal as number, annualRate: row.annual_rate as number | null, startDate: row.start_date as string | null, maturityDate: row.maturity_date as string | null, termMonths: row.term_months as number | null, interestReceived: row.interest_received as number, institution: row.institution as string | null });
      if (issue) fail(issue);
      if (row.quantity !== 1 || row.buy_price !== row.principal || row.current_price !== row.principal) fail('Giá và số lượng của tài sản lãi ngân hàng phải khớp với tiền gửi (số lượng 1).');
    } else {
      const issue = investmentValidation({ type: String(row.type), quantity: row.quantity as number, avgPrice: row.buy_price as number, currentPrice: row.current_price as number });
      if (issue) fail(issue);
    }
  }
  if (table === 'budgets' && row.period !== undefined && !['week', 'month'].includes(String(row.period))) fail('Chu kỳ ngân sách không hợp lệ.');
  if (table === 'tasks' && row.status !== undefined && !['todo', 'in_progress', 'review', 'done'].includes(String(row.status))) fail('Trạng thái công việc không hợp lệ.');
  if (table === 'journal' && row.mood !== undefined && row.mood !== null && (!Number.isInteger(row.mood) || Number(row.mood) < 1 || Number(row.mood) > 5)) fail('Tâm trạng nhật ký không hợp lệ.');
  if (table === 'habits' && row.streak !== undefined && row.streak !== null && (!Number.isInteger(row.streak) || Number(row.streak) < 0)) fail('Chuỗi thói quen không hợp lệ.');
  if (table === 'tasks' && Array.isArray(row.subtasks) && row.subtasks.some(item => !isObject(item) || typeof item.title !== 'string')) fail('Bước nhỏ không hợp lệ.');
  if (table === 'goals' && Array.isArray(row.milestones) && row.milestones.some(item => !isObject(item) || typeof item.title !== 'string')) fail('Mốc mục tiêu không hợp lệ.');
  if (table === 'activities' && Array.isArray(row.logs) && row.logs.some(item => !isObject(item) || typeof item.date !== 'string' || !validDate(item.date) || typeof item.value !== 'number')) fail('Lịch sử hoạt động không hợp lệ.');
  for (const key of ['tags', 'completed_dates', 'completed_habits', 'images']) if (Array.isArray(row[key]) && (row[key] as unknown[]).some(item => typeof item !== 'string')) fail(`Danh sách ${key} không hợp lệ.`);
  if (table === 'events') {
    if (row.end_date && row.date && String(row.end_date) < String(row.date)) fail('Ngày kết thúc sự kiện không được trước ngày bắt đầu.');
    for (const key of ['start_time', 'end_time']) if (row[key] !== undefined && row[key] !== null && !/^\d{2}:\d{2}(?::\d{2})?$/.test(String(row[key]))) fail('Giờ sự kiện không hợp lệ.');
  }
  return row;
}

export function parseBackup(text: string): ParsedBackup {
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) fail('Tệp quá lớn. Giới hạn 10 MB.');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return fail('Tệp không phải JSON hợp lệ.'); }
  if (!isObject(raw)) return fail('Bản sao lưu phải là một đối tượng JSON.');
  const warnings: string[] = [];
  let data: Record<string, unknown> = {};
  let profile: unknown;
  let exportedAt: string | undefined;
  const legacy = raw.app === undefined && Object.keys(raw).some(key => key.startsWith('app_'));
  if (legacy) {
    profile = raw.app_user;
    const owner = isObject(profile) && (typeof profile.id === 'string' || typeof profile.id === 'number') ? String(profile.id) : undefined;
    let foreignRows = 0;
    for (const [key, table] of Object.entries(legacyKeys)) if (raw[key] !== undefined) {
      if (owner && Array.isArray(raw[key])) {
        data[table] = (raw[key] as unknown[]).filter(row => {
          if (!isObject(row)) return true;
          const rowOwner = row.userId ?? row.user_id;
          if (rowOwner !== undefined && rowOwner !== null && String(rowOwner) !== owner) { foreignRows++; return false; }
          return true;
        });
      } else data[table] = raw[key];
    }
    if (foreignRows) warnings.push(`Đã bỏ qua ${foreignRows} bản ghi thuộc tài khoản khác trong tệp LocalStorage.`);
    if (raw.app_users !== undefined) warnings.push('Đã bỏ qua danh sách tài khoản toàn cục để bảo vệ quyền riêng tư.');
    warnings.push('Đã nhận dạng bản sao lưu LocalStorage cũ; dữ liệu sẽ được nhập vào tài khoản hiện tại.');
  } else {
    if (raw.app !== 'lifeos') return fail('Đây không phải bản sao lưu Life OS.');
    if (raw.version !== BACKUP_VERSION) return fail('Phiên bản bản sao lưu không được hỗ trợ.');
    if (!isObject(raw.data)) return fail('Bản sao lưu thiếu dữ liệu.');
    data = raw.data;
    const unknownTables = Object.keys(data).filter(key => !BACKUP_TABLES.includes(key as BackupTable));
    if (unknownTables.length) warnings.push(`Đã bỏ qua ${unknownTables.length} nhóm dữ liệu không được hỗ trợ trong tệp.`);
    profile = raw.profile;
    if (typeof raw.exportedAt === 'string') exportedAt = timestamp(raw.exportedAt);
  }

  const normalized: BackupData = {};
  const counts: Partial<Record<BackupTable, number>> = {};
  let total = 0;
  for (const table of BACKUP_TABLES) {
    if (data[table] === undefined) continue;
    if (!Array.isArray(data[table])) return fail(`${BACKUP_LABELS[table]} phải là danh sách.`);
    const rawRows = data[table] as unknown[];
    const rows = table === 'events' ? rawRows.filter(row => !isObject(row) || !(row.google_event_id || row.googleEventId || row.google_calendar_id || row.googleCalendarId || row.google_read_only === true || row.googleReadOnly === true || row.google_etag || row.googleEtag)) : rawRows;
    if (rows.length !== rawRows.length) warnings.push(`Đã bỏ qua ${rawRows.length - rows.length} sự kiện Google; hãy đồng bộ lại trong tài khoản hiện tại.`);
    const ids = new Set<string>();
    normalized[table] = rows.map(rawRow => {
      const row = normalizeRow(table, rawRow);
      const id = String(row.id);
      if (ids.has(id)) fail(`Bản sao lưu có ID trùng trong ${BACKUP_LABELS[table]}.`);
      ids.add(id);
      return row;
    });
    counts[table] = rows.length;
    total += rows.length;
  }
  const normalizedProfile = normalizeProfile(profile);
  const recognized = BACKUP_TABLES.some(table => data[table] !== undefined);
  if (!recognized && !normalizedProfile && (legacy || Object.keys(data).length > 0)) return fail('Không tìm thấy dữ liệu Life OS trong tệp.');
  if (total > 20000) return fail('Bản sao lưu có quá nhiều bản ghi (tối đa 20.000).');
  const backup: BackupFile = { app: 'lifeos', version: 1, data: normalized };
  if (exportedAt) backup.exportedAt = exportedAt;
  if (normalizedProfile) backup.profile = normalizedProfile;
  return { backup, counts, total, legacy, warnings };
}

export async function readBackupFile(file: File): Promise<ParsedBackup> {
  if (file.size > MAX_BACKUP_BYTES) fail('Tệp quá lớn. Giới hạn 10 MB.');
  const text = typeof file.text === 'function' ? await file.text() : await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || '')); reader.onerror = () => reject(reader.error || new Error('Không thể đọc tệp.')); reader.readAsText(file); });
  return parseBackup(text);
}

export function downloadBackup(backup: BackupFile): string {
  const filename = `lifeos-backup-${getLocalDateString()}.json`;
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
