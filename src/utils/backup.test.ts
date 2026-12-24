import { describe, expect, it } from 'vitest';
import { BACKUP_TABLES, MAX_BACKUP_BYTES, parseBackup, readBackupFile } from './backup';
import { DEFAULT_AI_PREFERENCES } from '../../shared/ai-settings';

const note = { id: 'n1', title: 'Ghi chú', content: 'Nội dung', pinned: false };
const backup = (data: Record<string, unknown>, profile?: unknown) => JSON.stringify({ app: 'lifeos', version: 1, data, ...(profile === undefined ? {} : { profile }) });

describe('Life OS backup parsing', () => {
  it('recognizes all cloud tables and strips owner/account identifiers', () => {
    const result = parseBackup(backup({ notes: [{ ...note, user_id: 'other', email: 'private@example.test', unexpected: true }], transactions: [] }, { full_name: 'Lan', avatar: 2, email: 'private@example.test', password: 'secret' }));
    expect(BACKUP_TABLES).toHaveLength(15);
    expect(result.total).toBe(1);
    expect(result.counts.notes).toBe(1);
    expect(result.backup.data.notes?.[0]).toEqual(note);
    expect(result.backup.profile).toEqual({ full_name: 'Lan', avatar: 2 });
    expect(JSON.stringify(result.backup)).not.toContain('private@example.test');
    expect(JSON.stringify(result.backup)).not.toContain('secret');
  });

  it('normalizes legacy local storage fields and excludes global accounts', () => {
    const result = parseBackup(JSON.stringify({ app_user: { id: 'old', email: 'private@example.test', name: 'Lan', settings: { theme: 'dark', language: 'vi', currency: 'VND', fiscalYearStart: 1 } }, app_users: [{ email: 'another@example.test' }], app_notes: [{ ...note, userId: 'old' }, { id: 'foreign', title: 'Private', userId: 'other' }], app_events: [{ id: 'e1', title: 'Sự kiện', startDate: '2026-12-21T09:30', endDate: '2026-12-22T10:15', isTask: true }], app_investments: [{ id: 'i1', name: 'VNM', type: 'stock', quantity: 1, avgPrice: 2, currentPrice: 3 }], app_journal: [{ id: 'j1', date: '2026-12-21', attachments: ['image'], locked: true, sleepHours: 7 }], app_activities: [{ id: 'a1', name: 'Chạy', targetPerDay: 5, logs: [{ date: '2026-12-21', value: 5 }] }] }));
    expect(result.legacy).toBe(true);
    expect(result.warnings.some(warning => warning.includes('toàn cục'))).toBe(true);
    expect(result.warnings.some(warning => warning.includes('1 bản ghi thuộc tài khoản khác'))).toBe(true);
    expect(result.backup.data.notes).toEqual([note]);
    expect(result.backup.data.events?.[0]).toEqual({ id: 'e1', title: 'Sự kiện', date: '2026-12-21', start_time: '09:30', end_date: '2026-12-22', end_time: '10:15' });
    expect(result.backup.data.investments?.[0]).toMatchObject({ buy_price: 2, current_price: 3 });
    expect(result.backup.data.journal?.[0]).toMatchObject({ images: ['image'], is_private: true, sleep_hours: 7 });
    expect(result.backup.data.activities?.[0]).toMatchObject({ target: 5, logs: [{ date: '2026-12-21', value: 5 }] });
    expect(result.backup.profile?.full_name).toBe('Lan');
    expect(JSON.stringify(result.backup)).not.toContain('example.test');
  });

  it('normalizes Vietnamese timestamps and fills an event end date when missing', () => {
    const result = parseBackup(backup({ notes: [{ ...note, created_at: '2026-12-21T08:15:00' }], events: [{ id: 'e', title: 'Sự kiện', date: '2026-12-21', end_date: null, start_time: '' }], tasks: [{ id: 't', title: 'Công việc', due_date: '', completed_at: '' }], debts: [{ id: 'd', type: 'owe', amount: 100, person: 'Lan', completed: true }] }));
    expect(result.backup.data.notes?.[0].created_at).toBe('2026-12-21T08:15:00+07:00');
    expect(result.backup.data.events?.[0]).toEqual({ id: 'e', title: 'Sự kiện', date: '2026-12-21', end_date: '2026-12-21' });
    expect(result.backup.data.tasks?.[0]).toEqual({ id: 't', title: 'Công việc' });
    expect(result.backup.data.debts?.[0].paid_amount).toBe(100);
  });

  it('preserves transaction wall-clock time and normalizes legacy aliases', () => {
    const base = { id: 't', type: 'expense', amount: 50000, category: 'Ăn uống', date: '2026-12-21' };
    expect(parseBackup(backup({ transactions: [{ ...base, transaction_time: '18:42:17' }] })).backup.data.transactions?.[0].transaction_time).toBe('18:42:17');
    expect(parseBackup(backup({ transactions: [{ ...base, time: '09:30' }] })).backup.data.transactions?.[0].transaction_time).toBe('09:30:00');
    expect(parseBackup(backup({ transactions: [{ ...base, transactionTime: '' }] })).backup.data.transactions?.[0]).not.toHaveProperty('transaction_time');
    expect(() => parseBackup(backup({ transactions: [{ ...base, transaction_time: '24:00' }] }))).toThrow('Giờ giao dịch');
  });

  it('preserves and validates AI preferences in profile backups without unknown fields', () => {
    const ai = { ...DEFAULT_AI_PREFERENCES, model: 'gemini-helium', customInstructions: 'Ưu tiên VND.' };
    const result = parseBackup(backup({}, { settings: { theme: 'dark', ai: { ...ai, apiKey: 'do-not-restore' } } }));
    expect(result.backup.profile?.settings).toEqual({ theme: 'dark', ai });
    expect(JSON.stringify(result.backup)).not.toContain('do-not-restore');
    expect(parseBackup(backup({}, { settings: { ai: { model: 'gemini-3.8-flash' } } })).backup.profile?.settings?.ai).toEqual({ ...DEFAULT_AI_PREFERENCES, model: 'gemini-3.8-flash' });
    expect(() => parseBackup(backup({}, { settings: { ai: { model: 'https://example.test' } } }))).toThrow('AI');
    expect(() => parseBackup(backup({}, { settings: { ai: { model: 'gemini-3.8-flash', thinking: 'minimal' } } }))).toThrow('AI');
    expect(() => parseBackup(backup({}, { settings: { ai: { customInstructions: 'x'.repeat(1001) } } }))).toThrow('AI');
  });

  it('does not restore AI read or write consent from a backup', () => {
    const result = parseBackup(backup({}, { settings: { theme: 'dark', aiDataAccess: 'all_including_locked', aiWriteAccess: { finance: true, journal: true } } }));
    expect(result.backup.profile?.settings).toEqual({ theme: 'dark' });
    expect(JSON.stringify(result.backup)).not.toContain('all_including_locked'); expect(JSON.stringify(result.backup)).not.toContain('aiWriteAccess');
  });

  it('does not import Google-derived event copies into another account', () => {
    const result = parseBackup(backup({ events: [{ id: 'local', title: 'Local', date: '2026-12-21' }, { id: 'google', title: 'Google', date: '2026-12-21', google_event_id: 'event' }, { id: 'etag', title: 'ETag', date: '2026-12-21', googleEtag: 'v1' }] }));
    expect(result.backup.data.events?.map(row => row.id)).toEqual(['local']); expect(result.warnings.some(warning => warning.includes('sự kiện Google'))).toBe(true);
  });

  it('preserves interest-bearing investments and validates their terms', () => {
    const result = parseBackup(backup({ investments: [{ id: 's', name: 'Sổ', type: 'deposit', principal: 1000000, annualRate: 5.5, startDate: '2026-01-31', maturityDate: '2026-07-31', termMonths: 6, interestReceived: 25000, institution: 'Ngân hàng' }] }));
    expect(result.backup.data.investments?.[0]).toMatchObject({ quantity: 1, buy_price: 1000000, current_price: 1000000, principal: 1000000, annual_rate: 5.5, start_date: '2026-01-31', maturity_date: '2026-07-31', term_months: 6, interest_received: 25000, institution: 'Ngân hàng' });
    expect(() => parseBackup(backup({ investments: [{ id: 'bad', name: 'Sổ', type: 'deposit', principal: 100, annual_rate: 5, start_date: '2026-02-01', maturity_date: '2026-01-01' }] }))).toThrow('sau ngày gửi');
  });

  it('accepts an explicitly empty backup', () => {
    expect(parseBackup(backup({})).total).toBe(0);
    expect(parseBackup(backup({ notes: [] })).counts.notes).toBe(0);
  });

  it('rejects malformed, wrong-version, unknown and structurally invalid files', () => {
    expect(() => parseBackup('{')).toThrow('JSON hợp lệ');
    expect(() => parseBackup('[]')).toThrow('đối tượng');
    expect(() => parseBackup(JSON.stringify({ app: 'other', version: 1, data: {} }))).toThrow('Life OS');
    expect(() => parseBackup(JSON.stringify({ app: 'lifeos', version: 2, data: {} }))).toThrow('Phiên bản');
    expect(() => parseBackup(backup({ unknown: [] }))).toThrow('Không tìm thấy');
    expect(() => parseBackup(backup({ notes: {} }))).toThrow('danh sách');
    expect(() => parseBackup(backup({ notes: [note, note] }))).toThrow('ID trùng');
    expect(() => parseBackup(backup({ notes: [{ title: 'Thiếu ID' }] }))).toThrow('Thiếu ID');
    expect(() => parseBackup(backup({ notes: [{ id: 'n' }] }))).toThrow('Thiếu title');
    expect(() => parseBackup(backup({ journal: [{ id: 'j', date: '2026-02-30' }] }))).toThrow('Ngày không hợp lệ');
    expect(() => parseBackup(backup({ transactions: [{ id: 't', type: 'expense', amount: -1, category: 'Ăn', date: '2026-12-21' }] }))).toThrow('lớn hơn 0');
    expect(() => parseBackup(backup({ events: [{ id: 'e', title: 'E', date: '2026-12-22', end_date: '2026-12-21' }] }))).toThrow('trước ngày bắt đầu');
    expect(() => parseBackup(backup({ notes: [note] }, { notifications: { email: 'yes' } }))).toThrow('thông báo');
  });

  it('rejects oversized files before reading or parsing', async () => {
    const tooLarge = new File(['x'], 'large.json');
    Object.defineProperty(tooLarge, 'size', { value: MAX_BACKUP_BYTES + 1 });
    await expect(readBackupFile(tooLarge)).rejects.toThrow('10 MB');
    expect(() => parseBackup(' '.repeat(MAX_BACKUP_BYTES + 1))).toThrow('10 MB');
  });
});
