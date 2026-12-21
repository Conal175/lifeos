import { describe, expect, it } from 'vitest';
import { calendarDate, formatLocalDateTime, getLocalDateString, isDateOverdue, parseLocalDate, parseToLocalDateString } from './date';

describe('Vietnam dates', () => {
  it('uses Vietnam date at UTC midnight', () => {
    expect(getLocalDateString(new Date('2026-12-20T17:30:00Z'))).toBe('2026-12-21');
    expect(getLocalDateString(new Date('2026-12-20T16:59:00Z'))).toBe('2026-12-20');
    expect(formatLocalDateTime('2026-12-20T17:30:00Z')).toBe('21/12/2026 00:30');
  });
  it('preserves calendar dates without UTC shifts', () => {
    expect(calendarDate(parseLocalDate('2026-12-21'))).toBe('2026-12-21');
    expect(parseToLocalDateString('2026-12-21')).toBe('2026-12-21');
    expect(parseToLocalDateString('2026-12-20T17:30:00Z')).toBe('2026-12-21');
  });
  it('does not mark today overdue', () => {
    expect(isDateOverdue('2026-12-21', '2026-12-21')).toBe(false);
    expect(isDateOverdue('2026-12-20', '2026-12-21')).toBe(true);
    expect(isDateOverdue('', '2026-12-21')).toBe(false);
  });
});
