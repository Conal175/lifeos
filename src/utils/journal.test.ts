import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Journal } from '../types';
import { parseLocalDate } from './date';
import { clearJournalDrafts, emptyJournalForm, filterJournal, journalChart, journalFormDirty, journalFormFrom, journalLocked, journalMood, journalSearch, journalStats, journalValidation, readJournalDrafts, validJournalDate, writeJournalDrafts, type JournalFilters } from './journal';

const entry = (id: string, date: string, data: Partial<Journal> = {}): Journal => ({ id, userId: 'user', date, content: id, mood: null, locked: true, attachments: [], ...data });
const filters = (data: Partial<JournalFilters> = {}): JournalFilters => ({ search: '', date: 'all', mood: 'all', privacy: 'all', sort: 'desc', from: '', to: '', ...data });
const now = parseLocalDate('2026-12-21');

afterEach(() => window.localStorage.clear());

describe('journal dates, search and filters', () => {
  it('validates calendar dates and folds Vietnamese accents and whitespace', () => {
    expect(validJournalDate('2024-02-29')).toBe(true); expect(validJournalDate('2026-02-29')).toBe(false); expect(validJournalDate('2026-13-01')).toBe(false);
    expect(journalSearch('  ĐIỀU  Cảm ơn ')).toBe('dieu cam on');
    const rows = [entry('a', '2020-01-01', { content: 'Điều cảm ơn hôm nay', mood: 3, locked: false }), entry('b', '2026-12-21', { content: 'Khác', mood: null })];
    expect(filterJournal(rows, filters({ search: 'dieu cam on' })).map(item => item.id)).toEqual(['a']);
    expect(filterJournal(rows, filters({ search: '01/01/2020' })).map(item => item.id)).toEqual(['a']);
    expect(filterJournal(rows, filters({ search: 'thứ tư' })).map(item => item.id)).toEqual(['a']);
    expect(filterJournal(rows, filters({ date: 'custom', from: '2020-01-01', to: '2020-01-01', mood: 3, privacy: 'open' })).map(item => item.id)).toEqual(['a']);
    expect(filterJournal(rows, filters({ mood: 'none', privacy: 'locked' })).map(item => item.id)).toEqual(['b']);
  });

  it('orders duplicate days by creation time and ID without collapsing entries', () => {
    const rows = [entry('z', '2026-12-21', { createdAt: '2026-12-21T10:00:00Z' }), entry('b', '2026-12-21', { createdAt: '2026-12-21T11:00:00Z' }), entry('a', '2026-12-21', { createdAt: '2026-12-21T11:00:00Z' }), entry('old', '2020-01-01')];
    expect(filterJournal(rows, filters()).map(item => item.id)).toEqual(['a', 'b', 'z', 'old']);
    expect(filterJournal(rows, filters({ sort: 'asc' })).map(item => item.id)).toEqual(['old', 'z', 'a', 'b']);
  });
});

describe('journal statistics and privacy', () => {
  it('averages only recorded values, keeps missing days null and counts unique streak days', () => {
    const rows = [entry('a', '2026-12-21', { mood: 1, sleepHours: 0 }), entry('b', '2026-12-21', { mood: 5, sleepHours: 8 }), entry('c', '2026-12-20', { mood: null, sleepHours: null }), entry('d', '2026-12-19', { mood: 3, weight: 65 }), entry('e', '2026-12-17', { mood: 4, weight: 64 })];
    const chart = journalChart(rows, now); expect(chart).toHaveLength(30); expect(chart[29]).toMatchObject({ mood: 3, sleep: 4 }); expect(chart[28]).toMatchObject({ mood: null, sleep: null }); expect(chart[27]).toMatchObject({ mood: 3, sleep: null });
    const stats = journalStats(rows, now); expect(stats).toMatchObject({ total: 5, thisMonth: 5, avgMood: 10 / 3, avgSleep: 4, latestWeight: 65, streak: 3 });
    const weighted = journalStats([entry('x', '2026-12-21', { mood: 5, sleepHours: 8 }), entry('y', '2026-12-21', { mood: 5, sleepHours: 8 }), entry('z', '2026-12-20', { mood: 1, sleepHours: 2 })], now); expect(weighted).toMatchObject({ avgMood: 3, avgSleep: 5, streak: 2 });
    expect(journalStats([], now)).toMatchObject({ total: 0, thisMonth: 0, avgMood: null, avgSleep: null, latestWeight: undefined, streak: 0 });
  });

  it('preserves historical mood 3 and treats missing privacy as locked', () => {
    expect(journalMood(3)).toBe(3); expect(journalMood(null)).toBeNull(); expect(journalMood(0)).toBeNull(); expect(journalLocked({ locked: undefined } as unknown as Journal)).toBe(true); expect(journalLocked({ locked: false })).toBe(false);
    expect(journalFormFrom(entry('legacy', '2020-01-01', { mood: 3, sleepHours: 0 })).mood).toBe(3);
  });

  it('validates optional fields without treating zero sleep as missing', () => {
    const base = { ...emptyJournalForm(), date: '2026-12-21', content: 'Nội dung' };
    expect(journalValidation(base)).toBeNull(); expect(journalValidation({ ...base, sleepHours: 0 })).toBeNull(); expect(journalValidation({ ...base, sleepHours: 24 })).toBeNull(); expect(journalValidation({ ...base, sleepHours: 24.01 })).toContain('Giấc ngủ'); expect(journalValidation({ ...base, weight: 0 })).toContain('Cân nặng'); expect(journalValidation({ ...base, content: ' ' })).toContain('nội dung');
    expect(journalFormDirty({ ...base, mood: 3 }, base)).toBe(true);
  });
});

describe('account-scoped journal drafts', () => {
  it('reports unavailable storage without claiming a draft was persisted', () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded'); });
    try { expect(writeJournalDrafts('a', { new: { form: emptyJournalForm(), savedAt: '2026-12-21T00:00:00Z' } })).toBe(false); } finally { storage.mockRestore(); }
  });

  it('isolates accounts, restores a draft and clears only the requested account', () => {
    const form = { ...emptyJournalForm(), date: '2026-12-21', content: 'Riêng tư' };
    expect(writeJournalDrafts('a', { new: { form, savedAt: '2026-12-21T00:00:00Z' } })).toBe(true);
    expect(readJournalDrafts('a').new.form).toEqual(form); expect(readJournalDrafts('b')).toEqual({});
    clearJournalDrafts('b'); expect(readJournalDrafts('a').new).toBeTruthy(); clearJournalDrafts('a'); expect(readJournalDrafts('a')).toEqual({});
  });
});
