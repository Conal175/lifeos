import { describe, expect, it, vi } from 'vitest';
import type { Event, Task } from '../types';
import { aiRecordId, aiSubtaskId, calculateFinanceScenarios, findCalendarConflicts, getAvailableAiSlots, uniqueAiTitles } from './ai-planning';
import { applyAiCalendarSlots } from './ai-apply';

const event = (overrides: Partial<Event> = {}): Event => ({ id: 'event', userId: 'user', title: 'Họp', description: '', startDate: '2026-12-21T09:15', endDate: '2026-12-21T10:05', color: '#6366f1', ...overrides });
const task = (overrides: Partial<Task> = {}): Task => ({ id: 'task', userId: 'user', title: 'Công việc', description: '', priority: 'medium', status: 'todo', completed: false, dueDate: '2026-12-21', createdAt: '', category: '', subtasks: [{ id: 'sub', title: 'Bước có giờ', completed: false, status: 'todo', dueDate: '2026-12-21', startTime: '11:00', endTime: '11:30' }], ...overrides });

describe('AI planning utilities', () => {
  it('finds minute-accurate free slots and treats touching endpoints as non-conflicting', () => {
    expect(findCalendarConflicts([event()], [], { date: '2026-12-21', start: '09:30', end: '10:00' })).toHaveLength(1);
    expect(findCalendarConflicts([event()], [], { date: '2026-12-21', start: '10:05', end: '10:30' })).toEqual([]);
    const slots = getAvailableAiSlots([event()], [task()], '2026-12-21', 30, 20);
    expect(slots).toContainEqual({ date: '2026-12-21', start: '08:30', end: '09:00' });
    expect(slots).not.toContainEqual({ date: '2026-12-21', start: '09:00', end: '09:30' });
    expect(slots).not.toContainEqual({ date: '2026-12-21', start: '11:00', end: '11:30' });
  });
  it('checks recurring events and overlapping multi-day occurrences', () => {
    const recurring = event({ startDate: '2026-12-21T09:00', endDate: '2026-12-21T10:00', recurring: 'weekly|2026-12-28' });
    expect(findCalendarConflicts([recurring], [], { date: '2026-12-28', start: '09:30', end: '10:00' })).toHaveLength(1);
    expect(findCalendarConflicts([recurring], [], { date: '2027-01-04', start: '09:30', end: '10:00' })).toEqual([]);
    const multi = event({ startDate: '2026-12-21T23:00', endDate: '2026-12-22T01:00', recurring: 'daily' });
    expect(findCalendarConflicts([multi], [], { date: '2026-12-22', start: '00:30', end: '01:00' })).toHaveLength(1);
    expect(findCalendarConflicts([multi], [], { date: '2026-12-22', start: '23:00', end: '23:30' })).toHaveLength(1);
  });
  it('creates stable UUID-shaped IDs and deduplicates normalized titles', () => {
    expect(aiRecordId('user|note|việc')).toBe(aiRecordId('user|note|việc'));
    expect(aiRecordId('user|note|việc')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(aiSubtaskId('task', '  Việc  ')).toBe(aiSubtaskId('task', 'việc'));
    expect(uniqueAiTitles([' A ', 'a', 'B'], ['b'])).toEqual(['A']);
  });
  it('calculates financial scenarios locally without inventing interest or fees', () => {
    const scenarios = calculateFinanceScenarios({ kind: 'debt', remaining: 1200, monthly: 400, deadline: '2027-03-21' }, '2026-12-21');
    expect(scenarios.map(item => item.monthly)).toEqual([300, 400, 500]);
    expect(scenarios.map(item => item.months)).toEqual([4, 3, 3]);
    expect(scenarios[1]).toMatchObject({ estimatedDate: '2027-03-21', meetsDeadline: true, monthlyToDeadline: 400 });
    expect(calculateFinanceScenarios({ kind: 'savings', remaining: 100, monthly: 0 })).toEqual([]);
  });
  it('does not save conflicting slots and skips identical retries', async () => {
    const add = vi.fn().mockResolvedValue(true);
    await expect(applyAiCalendarSlots([{ title: 'Khác', date: '2026-12-21', start: '09:30', end: '10:00' }], [event()], [], add, 'user')).rejects.toThrow('trùng Họp');
    expect(add).not.toHaveBeenCalled();
    const saved = await applyAiCalendarSlots([{ title: 'Họp', date: '2026-12-21', start: '09:15', end: '10:05' }], [event()], [], add, 'user');
    expect(saved).toContain('bỏ qua 1');
    expect(add).not.toHaveBeenCalled();
    const slots = [{ title: 'Tập trung', date: '2026-12-21', start: '13:00', end: '14:00' }];
    await applyAiCalendarSlots(slots, [], [], add, 'user');
    const id = add.mock.calls[0][0].id;
    await applyAiCalendarSlots(slots, [], [], add, 'user');
    expect(add.mock.calls[1][0].id).toBe(id);
  });
  it('rejects overlapping selected slots before any write', async () => {
    const add = vi.fn().mockResolvedValue(true);
    await expect(applyAiCalendarSlots([{ title: 'A', date: '2026-12-21', start: '13:00', end: '14:00' }, { title: 'B', date: '2026-12-21', start: '13:30', end: '14:30' }], [], [], add, 'user')).rejects.toThrow('bị trùng nhau');
    expect(add).not.toHaveBeenCalled();
  });
});
