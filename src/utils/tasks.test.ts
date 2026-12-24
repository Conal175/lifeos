import { describe, expect, it } from 'vitest';
import type { Subtask, Task } from '../types';
import { compareTasks, subtaskIsDone, taskDueLabel, taskIsDone, taskMatchesTime, taskProgress, taskStatusPatch, taskSubtasksPatch } from './tasks';

const day = '2026-12-21';
const now = '2026-12-21T10:00:00.000Z';
const step = (id: string, completed = false, status: Subtask['status'] = completed ? 'done' : 'todo'): Subtask => ({ id, title: id, completed, status });
const task = (id: string, dueDate = '', extra: Partial<Task> = {}): Task => ({ id, title: id, dueDate, priority: 'medium', status: 'todo', completed: false, subtasks: [], category: 'Công việc', description: '', userId: 'user', createdAt: now, ...extra });

describe('task workflow state', () => {
  it('completes and reopens parent and subtasks together without losing step metadata', () => {
    const original = task('parent', day, { subtasks: [{ ...step('one'), priority: 'high', dueDate: day, startTime: '09:00' }, step('two', true)] });
    const done = taskStatusPatch(original, 'done', now);
    expect(done).toMatchObject({ status: 'done', completed: true, completedAt: now, subtasks: [{ id: 'one', completed: true, status: 'done', priority: 'high', dueDate: day, startTime: '09:00' }, { id: 'two', completed: true, status: 'done' }] });
    expect(original.subtasks[0].completed).toBe(false);
    expect(taskStatusPatch(done, 'todo', now)).toMatchObject({ status: 'todo', completed: false, completedAt: null, subtasks: [{ completed: false, status: 'todo' }, { completed: false, status: 'todo' }] });
    expect(taskStatusPatch({ ...done, completedAt: 'old' }, 'done', now).completedAt).toBe('old');
  });

  it('recomputes progress when a step is toggled, added or removed', () => {
    const one = step('one', true); const two = step('two');
    expect(taskProgress(task('p', day, { subtasks: [one, two] }))).toEqual({ completed: 1, total: 2, percent: 50 });
    expect(taskSubtasksPatch(task('p', day, { subtasks: [one, two] }), [one, { ...two, completed: true, status: 'done' }], now)).toMatchObject({ status: 'done', completed: true, completedAt: now });
    expect(taskSubtasksPatch(task('p', day, { status: 'done', completed: true, completedAt: now, subtasks: [one] }), [one, two], now)).toMatchObject({ status: 'in_progress', completed: false, completedAt: null });
    expect(taskSubtasksPatch(task('p', day, { status: 'in_progress', subtasks: [two] }), [two], now)).toMatchObject({ status: 'todo', completed: false });
    expect(taskSubtasksPatch(task('p', day, { subtasks: [one, two] }), [one], now)).toMatchObject({ status: 'done', completed: true });
    expect(taskSubtasksPatch(task('p', day, { status: 'review' }), [], now)).toMatchObject({ status: 'review', completed: false });
    expect(subtaskIsDone(step('legacy', false, 'done'))).toBe(true);
    expect(taskIsDone(task('legacy', day, { status: 'todo', completed: true }))).toBe(true);
  });

  it('uses Vietnam calendar dates and readable due labels for today, tomorrow and overdue', () => {
    expect(taskMatchesTime(task('today', `${day}T23:00`), 'today', day)).toBe(true);
    expect(taskMatchesTime(task('overdue', '2026-12-20'), 'overdue', day)).toBe(true);
    expect(taskMatchesTime(task('future', '2026-12-22'), 'upcoming', day)).toBe(true);
    expect(taskMatchesTime(task('none'), 'upcoming', day)).toBe(false);
    expect(taskMatchesTime(task('done', day, { status: 'done' }), 'today', day)).toBe(false);
    expect(taskDueLabel(day, false, day)).toEqual({ text: 'Hôm nay · 21/12', title: '21/12/2026', tone: 'today' });
    expect(taskDueLabel('2026-12-22', false, day)).toEqual({ text: 'Ngày mai · 22/12', title: '22/12/2026', tone: 'future' });
    expect(taskDueLabel('2026-12-19', false, day)).toEqual({ text: 'Quá hạn 2 ngày · 19/12', title: '19/12/2026', tone: 'overdue' });
    expect(taskDueLabel('2026-12-19', true, day).tone).toBe('muted');
    expect(taskDueLabel('2027-01-02', false, day).text).toBe('02/01/2027');
    expect(taskDueLabel('2025-12-31', false, day).text).toContain('31/12/2025');
    expect(taskDueLabel('2027-01-01', false, '2026-12-31').text).toBe('Ngày mai · 01/01');
    expect(taskDueLabel('2026-02-30', false, day).text).toBe('Không có hạn');
  });

  it('prioritizes overdue and today while retaining undated and completed tasks in All', () => {
    const rows = [task('done', day, { status: 'done' }), task('undated'), task('future', '2026-12-22'), task('today', day), task('overdue', '2026-12-19'), task('oldest', '2026-12-18')];
    expect(rows.sort((a, b) => compareTasks(a, b, 'focus', 'asc', day)).map(item => item.id)).toEqual(['oldest', 'overdue', 'today', 'future', 'undated', 'done']);
    expect(compareTasks(task('urgent', day, { priority: 'urgent' }), task('low', day, { priority: 'low' }), 'focus', 'asc', day)).toBeLessThan(0);
    expect(compareTasks(task('no-date'), task('dated', day), 'dueDate', 'desc', day)).toBeGreaterThan(0);
  });
});
