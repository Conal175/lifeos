import { createClient, SupabaseClient, Session, User as SupabaseUser } from '@supabase/supabase-js';
import { calendarDate, getDaysAgo } from '../utils/date';
import type { BackupFile, BackupImportResult } from '../utils/backup';
import type { GoogleCalendarEventPatch } from '../../shared/google-calendar';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = (): boolean => {
  return !!(supabaseUrl && supabaseAnonKey && supabaseUrl !== '' && supabaseAnonKey !== '' && !supabaseUrl.includes('placeholder'));
};

export const supabase: SupabaseClient = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-key',
  { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } }
);

export type { Session, SupabaseUser };

// --- AUTH FUNCTIONS ---
export const signUp = async (email: string, password: string, fullName: string) => {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName } } });
  if (error) throw error; return data;
};

export const signIn = async (email: string, password: string) => {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error; return data;
};

export const requestPasswordReset = async (email: string, redirectTo: string) => {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
};

export const setNewPassword = async (password: string) => {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
};

export const signOut = async () => {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
};

export const getSession = async (): Promise<Session | null> => {
  if (!isSupabaseConfigured()) return null;
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error; return session;
};

export const getCurrentUser = async (): Promise<SupabaseUser | null> => {
  if (!isSupabaseConfigured()) return null;
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw error; return user;
};

export const onAuthStateChange = (callback: (event: string, session: Session | null) => void) => {
  if (!isSupabaseConfigured()) return { data: { subscription: { unsubscribe: () => {} } } };
  return supabase.auth.onAuthStateChange(callback);
};

// ==================== BỘ PHIÊN DỊCH VÀ ÉP KIỂU ====================

function toDbFormat(tableName: string, data: any) {
  const dbData = { ...data };
  if (dbData.userId) { dbData.user_id = dbData.userId; delete dbData.userId; }

  const mappings: Record<string, string> = {
    dueDate: 'due_date', startDate: 'start_date', endDate: 'end_date',
    weekStart: 'week_start', weekEnd: 'week_end',
    createdAt: 'created_at', updatedAt: 'updated_at', completedAt: 'completed_at',
    completedDates: 'completed_dates', sleepHours: 'sleep_hours',
    completedHabits: 'completed_habits', estimatedHours: 'estimated_hours',
    currentPrice: 'current_price', annualRate: 'annual_rate', maturityDate: 'maturity_date', termMonths: 'term_months', interestReceived: 'interest_received', transferDirection: 'transfer_direction',
    savingsMovementId: 'savings_movement_id', debtPaymentId: 'debt_payment_id',
    goalId: 'goal_id', debtId: 'debt_id', taskId: 'task_id', paidAmount: 'paid_amount',
    googleCalendarId: 'google_calendar_id', googleEventId: 'google_event_id', googleHtmlLink: 'google_html_link', googleReadOnly: 'google_read_only', googleEtag: 'google_etag', googleOrigin: 'google_origin', googleCalendarName: 'google_calendar_name', googleAccessRole: 'google_access_role', googleRecurringEventId: 'google_recurring_event_id', googleRecurrence: 'google_recurrence', googleOriginalStart: 'google_original_start', googleEventType: 'google_event_type', googleColorId: 'google_color_id', googleConferenceLink: 'google_conference_link', googleData: 'google_data', googleStatus: 'google_status', googleGenerated: 'google_generated', guestsCanInviteOthers: 'guests_can_invite_others', guestsCanModify: 'guests_can_modify', guestsCanSeeOtherGuests: 'guests_can_see_other_guests',
  };

  for (const [frontKey, dbKey] of Object.entries(mappings)) {
    if (dbData[frontKey] !== undefined) {
      dbData[dbKey] = dbData[frontKey];
      delete dbData[frontKey];
    }
  }

  if (tableName === 'transactions' && dbData.time !== undefined) {
    dbData.transaction_time = dbData.time; delete dbData.time;
  }
  if (tableName === 'investments' && dbData.avgPrice !== undefined) {
    dbData.buy_price = dbData.avgPrice; delete dbData.avgPrice;
  }
  if (tableName === 'activities' && dbData.targetPerDay !== undefined) {
    dbData.target = dbData.targetPerDay; delete dbData.targetPerDay;
  }
  if (tableName === 'journal') {
    if (dbData.attachments !== undefined) { dbData.images = dbData.attachments; delete dbData.attachments; }
    if (dbData.locked !== undefined) { dbData.is_private = dbData.locked; delete dbData.locked; }
  }
  if (tableName === 'events') {
    if (dbData.allDay === true) { dbData.start_time = null; dbData.end_time = null; }
    delete dbData.allDay; delete dbData.googleCalendarId; delete dbData.google_calendar_id; delete dbData.addConference; delete dbData.notifyGuests; delete dbData.scope; delete dbData.destinationCalendarId;
    if (dbData.start_date) {
      const parts = dbData.start_date.split('T');
      dbData.date = parts[0];
      if (parts[1]) dbData.start_time = parts[1];
      delete dbData.start_date;
    }
    if (dbData.end_date) {
      const parts = dbData.end_date.split('T');
      dbData.end_date = parts[0];
      if (parts[1]) dbData.end_time = parts[1];
    }
    if (dbData.isTask !== undefined) delete dbData.isTask;
  }

  return dbData;
}

export function fromDbFormat(tableName: string, dbData: any) {
  const obj = { ...dbData, userId: dbData.user_id };
  delete obj.user_id;

  const mappings: Record<string, string> = {
    due_date: 'dueDate', start_date: 'startDate', end_date: 'endDate',
    week_start: 'weekStart', week_end: 'weekEnd',
    created_at: 'createdAt', updated_at: 'updatedAt', completed_at: 'completedAt',
    completed_dates: 'completedDates', sleep_hours: 'sleepHours',
    completed_habits: 'completedHabits', estimated_hours: 'estimatedHours',
    current_price: 'currentPrice', annual_rate: 'annualRate', maturity_date: 'maturityDate', term_months: 'termMonths', interest_received: 'interestReceived', transfer_direction: 'transferDirection',
    savings_movement_id: 'savingsMovementId', debt_payment_id: 'debtPaymentId',
    goal_id: 'goalId', debt_id: 'debtId', task_id: 'taskId', paid_amount: 'paidAmount',
    google_calendar_id: 'googleCalendarId', google_event_id: 'googleEventId', google_html_link: 'googleHtmlLink', google_read_only: 'googleReadOnly', google_etag: 'googleEtag', google_origin: 'googleOrigin', google_calendar_name: 'googleCalendarName', google_access_role: 'googleAccessRole', google_recurring_event_id: 'googleRecurringEventId', google_recurrence: 'googleRecurrence', google_original_start: 'googleOriginalStart', google_event_type: 'googleEventType', google_color_id: 'googleColorId', google_conference_link: 'googleConferenceLink', google_data: 'googleData', google_status: 'googleStatus', google_generated: 'googleGenerated', guests_can_invite_others: 'guestsCanInviteOthers', guests_can_modify: 'guestsCanModify', guests_can_see_other_guests: 'guestsCanSeeOtherGuests',
  };

  for (const [dbKey, frontKey] of Object.entries(mappings)) {
    if (obj[dbKey] !== undefined) {
      obj[frontKey] = obj[dbKey];
      delete obj[dbKey];
    }
  }

  if (tableName === 'investments' && obj.buy_price !== undefined) {
    obj.avgPrice = obj.buy_price; delete obj.buy_price;
  }
  if (tableName === 'activities' && obj.target !== undefined) {
    obj.targetPerDay = obj.target; delete obj.target;
  }
  if (tableName === 'journal') {
    if (obj.images !== undefined) { obj.attachments = obj.images; delete obj.images; }
    obj.locked = obj.is_private !== false; delete obj.is_private;
  }
  if (tableName === 'events' && obj.date) {
    const endDate = obj.endDate || obj.date;
    obj.startDate = obj.start_time ? `${obj.date}T${obj.start_time}` : obj.date;
    obj.endDate = obj.end_time ? `${endDate}T${obj.end_time}` : endDate;
  }

  const numberFields = ['amount', 'limit', 'spent', 'quantity', 'avgPrice', 'currentPrice', 'principal', 'annualRate', 'termMonths', 'interestReceived', 'target', 'current', 'estimatedHours', 'weight', 'sleepHours', 'targetPerDay', 'paidAmount'];
  for (const field of numberFields) {
    if (obj[field] !== undefined && obj[field] !== null) {
      obj[field] = Number(obj[field]);
    }
  }

  if (tableName === 'tasks') {
    obj.subtasks = obj.subtasks || [];
    obj.status = obj.status || 'todo';
    obj.priority = obj.priority || 'medium';
    obj.dueDate = obj.dueDate || '';
    obj.description = obj.description || '';
  }
  if (tableName === 'transactions') {
    obj.tags = obj.tags || [];
    if (obj.transaction_time !== undefined) { obj.time = obj.transaction_time; delete obj.transaction_time; }
  }
  if (tableName === 'habits') obj.completedDates = obj.completedDates || [];
  if (tableName === 'activities') obj.logs = obj.logs || [];
  if (tableName === 'goals') obj.milestones = obj.milestones || [];
  if (tableName === 'notes') obj.content = obj.content || '';
  if (tableName === 'journal') {
    obj.completedHabits = obj.completedHabits || [];
    obj.attachments = obj.attachments || [];
    obj.content = obj.content || '';
  }
  if (tableName === 'savings_goals') obj.current = obj.current || 0;
  if (tableName === 'debts') {
    if (obj.completed === undefined || obj.completed === null) obj.completed = false;
    if (obj.paidAmount === undefined || obj.paidAmount === null) obj.paidAmount = obj.completed ? obj.amount : 0;
  }

  return obj;
}

export async function fetchUserData<T>(tableName: string, userId: string, dateColumn?: string, daysLimit: number = 30): Promise<T[]> {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const columnMap: Record<string, string> = { startDate: tableName === 'events' ? 'date' : 'start_date', endDate: 'end_date', dueDate: 'due_date', createdAt: 'created_at' };
  const dbDateColumn = dateColumn ? columnMap[dateColumn] || dateColumn : undefined;
  if ((tableName === 'transactions' || tableName === 'journal') && !dbDateColumn) {
    const rows: any[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      let page = supabase.from(tableName).select('*').eq('user_id', userId).order('date', { ascending: false });
      if (tableName === 'journal') page = page.order('created_at', { ascending: false, nullsFirst: false });
      const { data, error } = await page.order('id', { ascending: true }).range(offset, offset + pageSize - 1);
      if (error) throw error;
      const batch = data || []; rows.push(...batch);
      if (batch.length < pageSize) return rows.map(item => fromDbFormat(tableName, item)) as T[];
    }
  }
  let query = supabase.from(tableName).select('*').eq('user_id', userId);
  if (dbDateColumn) query = query.gte(dbDateColumn, calendarDate(getDaysAgo(daysLimit)));
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map((item: any) => fromDbFormat(tableName, item)) as T[];
}

export async function fetchAiOperationRows(tableName: string, userId: string): Promise<Record<string, unknown>[]> {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const rows: Record<string, unknown>[] = [];
  const pageSize = 200; const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    for (let offset = 0; offset <= 10_000; offset += pageSize) {
      const end = offset === 10_000 ? offset : offset + pageSize - 1;
      const { data, error } = await supabase.from(tableName).select('*').eq('user_id', userId).order('id', { ascending: true }).range(offset, end).abortSignal(controller.signal);
      if (controller.signal.aborted) throw new Error('Không thể kiểm tra dữ liệu hiện tại trong thời gian cho phép. Vui lòng thử lại.');
      if (error) throw error;
      const raw = data || [];
      if (offset === 10_000) { if (raw.length) throw new Error('Dữ liệu quá lớn để kiểm tra thao tác an toàn. Hãy thu hẹp yêu cầu hoặc dùng trang tương ứng.'); return rows; }
      const page = raw.filter((row: any) => row.user_id === userId).map((row: any) => fromDbFormat(tableName, row));
      rows.push(...page);
      if (raw.length < pageSize) return rows;
    }
    return rows;
  } finally { clearTimeout(timer); }
}

export async function insertData(tableName: string, data: any, idempotent = false) {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  if (tableName === 'events' && data.googleCalendarId && !data.googleEventId) { const { createGoogleCalendarEvent } = await import('./google-calendar'); const patch = googleEventChanges(data.id || '', data); await createGoogleCalendarEvent({ ...patch, title: data.title, startDate: patch.startDate || String(data.startDate || data.date || '').split('T')[0], calendarId: data.googleCalendarId, localId: data.id, ...(data.googleOrigin ? {} : {}) }); return; }
  const dbData = toDbFormat(tableName, data);
  const { data: saved, error } = await supabase.from(tableName).insert(dbData).select('id').maybeSingle();
  if (error) {
    if (idempotent && data.id && error.code === '23505') {
      const { data: existing, error: lookupError } = await supabase.from(tableName).select('id').eq('id', data.id).maybeSingle();
      if (lookupError) throw lookupError;
      if (existing?.id === data.id) return;
    }
    throw error;
  }
  if (!saved) throw new Error('Không thể xác nhận dữ liệu đã được lưu. Vui lòng thử lại.');
}

async function eventSource(id: string) {
  const { data, error } = await supabase.from('events').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

function googleEventChanges(id: string, data: Record<string, unknown>, etag?: string | null): GoogleCalendarEventPatch {
  const patch: GoogleCalendarEventPatch = { eventId: id, ...(etag ? { etag } : {}) };
  if (typeof data.title === 'string') patch.title = data.title;
  if (typeof data.description === 'string') patch.description = data.description;
  const start = typeof data.startDate === 'string' ? data.startDate : typeof data.date === 'string' ? data.date : undefined;
  const end = typeof data.endDate === 'string' ? data.endDate : typeof data.end_date === 'string' ? data.end_date : undefined;
  if (start) { patch.startDate = start.split('T')[0]; if (start.includes('T')) patch.startTime = start.split('T')[1].slice(0, 5); }
  if (end) { patch.endDate = end.split('T')[0]; if (end.includes('T')) patch.endTime = end.split('T')[1].slice(0, 5); }
  if (typeof data.start_time === 'string') patch.startTime = data.start_time.slice(0, 5);
  if (typeof data.end_time === 'string') patch.endTime = data.end_time.slice(0, 5);
  if (data.start_time === null && data.end_time === null || data.allDay === true) patch.allDay = true;
  if (data.allDay === false) patch.allDay = false;
  for (const field of ['location', 'attendees', 'reminders', 'transparency', 'visibility', 'color', 'colorId', 'recurrence', 'recurring', 'guestsCanInviteOthers', 'guestsCanModify', 'guestsCanSeeOtherGuests', 'attachments', 'addConference', 'notifyGuests', 'scope', 'calendarId', 'destinationCalendarId', 'timeZone'] as const) if (data[field] !== undefined) (patch as any)[field] = data[field];
  if (Object.keys(patch).filter(key => key !== 'eventId' && key !== 'etag' && key !== 'calendarId' && key !== 'scope' && key !== 'notifyGuests').length === 0) throw new Error('Chọn ít nhất một trường cần sửa trên Google Calendar.');
  return patch;
}

export async function updateData(tableName: string, id: string, data: any) {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  if (tableName === 'events') {
    const source = await eventSource(id);
    if (source?.google_event_id) { const { updateGoogleCalendarEvent } = await import('./google-calendar'); await updateGoogleCalendarEvent({ ...googleEventChanges(source.google_event_id, data, source.google_etag), ...(source.google_calendar_id ? { calendarId: source.google_calendar_id } : {}) }); return; }
    if (source?.google_read_only) throw new Error('Không thể sửa sự kiện Google thiếu mã nguồn. Hãy đồng bộ lại lịch.');
    if (data.googleCalendarId && !source?.google_event_id) { const { createGoogleCalendarEvent } = await import('./google-calendar'); const patch = googleEventChanges(id, data); await createGoogleCalendarEvent({ ...patch, title: data.title || source?.title, startDate: patch.startDate || String(data.startDate || source?.date || '').split('T')[0], calendarId: data.googleCalendarId, localId: id }); return; }
  }
  const dbData = toDbFormat(tableName, data);
  const { data: saved, error } = await supabase.from(tableName).update(dbData).eq('id', id).select('id').maybeSingle();
  if (error) throw error;
  if (!saved) throw new Error('Không tìm thấy dữ liệu để cập nhật. Vui lòng tải lại và thử lại.');
}

export async function deleteData(table: string, id: string): Promise<boolean> {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  if (table === 'events') { const source = await eventSource(id); if (source?.google_event_id) { const { deleteGoogleCalendarEvent } = await import('./google-calendar'); await deleteGoogleCalendarEvent({ eventId: source.google_event_id, ...(source.google_calendar_id ? { calendarId: source.google_calendar_id } : {}), ...(source.google_etag ? { etag: source.google_etag } : {}) }); return true; } if (source?.google_read_only) throw new Error('Không thể xóa sự kiện Google thiếu mã nguồn. Hãy đồng bộ lại lịch.'); }
  const { data: removed, error } = await supabase.from(table).delete().eq('id', id).select('id').maybeSingle();
  if (error) throw error;
  if (!removed) throw new Error('Không tìm thấy dữ liệu để xóa. Vui lòng tải lại và thử lại.');
  return true;
}

async function financeRpc(name: string, args: Record<string, unknown>) {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const { error } = await supabase.rpc(name, args);
  if (error) throw error;
}

export const applySavingsMovement = (goalId: string, amount: number, direction: 'deposit' | 'withdraw', createTransaction: boolean, date: string, requestId: string) =>
  financeRpc('apply_savings_movement', { p_goal_id: goalId, p_amount: amount, p_direction: direction, p_create_transaction: createTransaction, p_date: date, p_request_id: requestId });

export const recordDebtPayment = (debtId: string, amount: number, createTransaction: boolean, date: string, requestId: string) =>
  financeRpc('record_debt_payment', { p_debt_id: debtId, p_amount: amount, p_create_transaction: createTransaction, p_date: date, p_request_id: requestId });

export const undoDebtPayment = (debtId: string) => financeRpc('undo_debt_payment', { p_debt_id: debtId });
export const deleteDebtRecord = (debtId: string) => financeRpc('delete_debt_record', { p_debt_id: debtId });
export const deleteSavingsGoalRecord = (goalId: string) => financeRpc('delete_savings_goal', { p_goal_id: goalId });

export async function fetchUserProfile(userId: string) {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

export async function updateUserProfile(userId: string, profile: Record<string, unknown>) {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const { data, error } = await supabase.from('profiles').upsert({ id: userId, ...profile }).select().single();
  if (error) throw error;
  return data;
}

function backupError(error: { code?: string; message?: string }) {
  if (error.code === '42501') return new Error('Bạn cần đăng nhập hoặc không có quyền sao lưu dữ liệu của tài khoản này.');
  if (error.code === 'PGRST202' || error.code === '42883') return new Error('Cơ sở dữ liệu chưa có tính năng sao lưu. Vui lòng áp dụng migration đợt 2 cho Supabase rồi thử lại.');
  if (error.code === '23503') return new Error('Dữ liệu liên kết không tồn tại hoặc không thuộc tài khoản hiện tại. Không có thay đổi nào được nhập.');
  return error;
}

export async function exportCloudBackup(): Promise<BackupFile> {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const { data, error } = await supabase.rpc('lifeos_export_backup');
  if (error) throw backupError(error);
  if (!data || data.app !== 'lifeos' || data.version !== 1 || !data.data || typeof data.data !== 'object') throw new Error('Không thể xác nhận bản sao lưu từ Supabase. Vui lòng thử lại.');
  return data as BackupFile;
}

export async function importCloudBackup(backup: BackupFile, restoreProfile = false): Promise<BackupImportResult> {
  if (!isSupabaseConfigured()) throw new Error('SUPABASE_NOT_CONFIGURED');
  const { data, error } = await supabase.rpc('lifeos_import_backup', { p_backup: backup, p_restore_profile: restoreProfile });
  if (error) throw backupError(error);
  if (!data || typeof data.totalInserted !== 'number' || typeof data.totalSkipped !== 'number' || !data.inserted || !data.skipped) throw new Error('Không thể xác nhận kết quả nhập dữ liệu. Vui lòng thử lại.');
  return data as BackupImportResult;
}
