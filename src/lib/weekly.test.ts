import { describe, expect, it } from 'vitest';
import { computeWeeklyStats, formatWeekLabel, hasAnyActivity, todayIso, upcomingEvents, weekRangeFor, weeksBetween, weeklyDigestPrompt, type WeeklyInput, type WeekRange } from './weekly';
import type { Event, Task, Transaction } from '../types';

// Fixed instant: Wednesday 2026-12-23 (VN) → week Mon 2026-12-21 … Sun 2026-12-27.
const NOW = new Date('2026-12-23T04:00:00Z');
const RANGE: WeekRange = { start: '2026-12-21', end: '2026-12-27' };

const empty: WeeklyInput = { tasks: [], transactions: [], journal: [], habits: [], activities: [], events: [] };

function task(partial: Partial<Task>): Task {
  return { id: 't', userId: 'u', title: 'Việc', description: '', priority: 'medium', status: 'todo', completed: false, subtasks: [], dueDate: '', createdAt: '2026-12-01', category: '', ...partial };
}
function tx(partial: Partial<Transaction>): Transaction {
  return { id: 'x', userId: 'u', type: 'expense', amount: 0, category: 'Khác', description: '', tags: [], date: '2026-12-01', ...partial };
}

describe('week range (Vietnam timezone, Monday start)', () => {
  it('maps any day of the week to its Monday–Sunday range', () => {
    expect(weekRangeFor(NOW)).toEqual(RANGE);
    expect(weekRangeFor(new Date('2026-12-21T00:00:00Z'))).toEqual(RANGE); // Monday
    expect(weekRangeFor(new Date('2026-12-27T15:59:59Z'))).toEqual(RANGE); // Sunday late VN
    expect(weekRangeFor(new Date('2026-12-28T00:00:00Z'))).toEqual({ start: '2026-12-28', end: '2027-01-03' }); // crosses the year
  });

  it('shifts by whole weeks and counts distance between reviews', () => {
    expect(weekRangeFor(NOW, -1)).toEqual({ start: '2026-12-14', end: '2026-12-20' });
    expect(weekRangeFor(NOW, 1)).toEqual({ start: '2026-12-28', end: '2027-01-03' });
    expect(weeksBetween('2026-12-21', '2026-12-14')).toBe(-1);
    expect(weeksBetween('2026-12-21', '2027-01-04')).toBe(2);
    expect(todayIso(NOW)).toBe('2026-12-23');
  });

  it('formats a compact week label', () => {
    expect(formatWeekLabel(RANGE)).toBe('21/12 – 27/12/2026');
  });
});

describe('computeWeeklyStats', () => {
  it('classifies tasks by completion, creation and overdue dates', () => {
    const stats = computeWeeklyStats({
      ...empty,
      tasks: [
        task({ id: 'done-in', completed: true, status: 'done', completedAt: '2026-12-22T08:00:00Z', createdAt: '2026-12-20' }),
        task({ id: 'done-late', completed: true, status: 'done', completedAt: '2026-12-28T08:00:00Z' }), // next week → not counted
        task({ id: 'created-in', createdAt: '2026-12-23T01:00:00Z' }),
        task({ id: 'overdue', dueDate: '2026-12-22', createdAt: '2026-12-01' }), // open past due before today
        task({ id: 'open-future', dueDate: '2026-12-26', createdAt: '2026-12-01' }), // due later this week, not overdue yet
      ],
    }, RANGE, NOW);
    expect(stats.tasksDone).toBe(1);
    expect(stats.tasksCreated).toBe(1);
    expect(stats.tasksOverdue).toBe(1);
    expect(stats.tasksRemaining).toBe(3);
  });

  it('sums income and expense with the global transaction-flow semantics', () => {
    const stats = computeWeeklyStats({
      ...empty,
      transactions: [
        tx({ id: 'sale', type: 'income', amount: 1_000_000, date: '2026-12-22' }),
        tx({ id: 'food', type: 'expense', amount: 300_000, date: '2026-12-23' }),
        tx({ id: 'debt-in', type: 'transfer', amount: 200_000, transferDirection: 'debt_collection', date: '2026-12-24' }),
        tx({ id: 'debt-out', type: 'transfer', amount: 50_000, transferDirection: 'debt_payment', date: '2026-12-25' }),
        tx({ id: 'move', type: 'transfer', amount: 999, transferDirection: 'deposit', date: '2026-12-25' }),
        tx({ id: 'old', type: 'expense', amount: 700_000, date: '2026-12-15' }), // previous week
      ],
    }, RANGE, NOW);
    expect(stats.income).toBe(1_200_000); // sale + debt_collection → Thu
    expect(stats.expense).toBe(350_000); // food + debt_payment → Chi; internal transfer excluded
    expect(stats.net).toBe(850_000);
    expect(stats.prevExpense).toBe(700_000);
    expect(stats.expenseDeltaPct).toBe(-50); // 350k vs 700k
  });

  it('counts journal entries with an average mood and habit/activity days', () => {
    const stats = computeWeeklyStats({
      ...empty,
      journal: [
        { id: 'j1', userId: 'u', date: '2026-12-21', content: 'vui', mood: 5, attachments: [], locked: false },
        { id: 'j2', userId: 'u', date: '2026-12-25', content: 'ok', mood: 4, attachments: [], locked: false },
        { id: 'j3', userId: 'u', date: '2026-12-10', content: 'cũ', mood: 1, attachments: [], locked: false },
      ],
      habits: [
        { id: 'h1', userId: 'u', name: 'Đọc', icon: '', color: '', streak: 6, completedDates: ['2026-12-21', '2026-12-22', '2026-12-30'], frequency: 'daily' },
        { id: 'h2', userId: 'u', name: 'Chạy', icon: '', color: '', streak: 2, completedDates: ['2026-12-15'], frequency: 'daily' },
      ],
      activities: [
        { id: 'a1', userId: 'u', name: 'Nước', icon: '', color: '', unit: 'ly', targetPerDay: 8, logs: [{ date: '2026-12-22', value: 9 }, { date: '2026-12-23', value: 4 }, { date: '2026-12-01', value: 10 }] },
      ],
    }, RANGE, NOW);
    expect(stats.journalEntries).toBe(2);
    expect(stats.journalMoodAvg).toBe(4.5);
    expect(stats.habitsActive).toBe(1); // h2 only completed last week
    expect(stats.habitDays).toBe(2); // two dates inside the range for h1
    expect(stats.habitMaxStreak).toBe(6);
    expect(stats.activitiesTracked).toBe(1);
    expect(stats.activityDaysHit).toBe(1); // only 2026-12-22 reaches the target
  });

  it('counts events inside the range and flags an empty week', () => {
    const stats = computeWeeklyStats({
      ...empty,
      events: [
        { id: 'e1', userId: 'u', title: 'Họp', description: '', startDate: '2026-12-24', endDate: '', color: '' },
        { id: 'e2', userId: 'u', title: 'Cũ', description: '', startDate: '2026-12-01', endDate: '', color: '' },
      ],
    }, RANGE, NOW);
    expect(stats.eventsInWeek).toBe(1);
    expect(hasAnyActivity(stats)).toBe(true);
    expect(hasAnyActivity(computeWeeklyStats(empty, RANGE, NOW))).toBe(false);
  });
});

describe('upcoming events and digest prompt', () => {
  it('lists the next seven days sorted by date and time, capped', () => {
    const events: Event[] = Array.from({ length: 8 }, (_, index) => ({
      id: `e${index}`, userId: 'u', title: `Sự kiện ${index}`, description: '',
      startDate: `2026-12-2${index < 4 ? 4 : 5}`, endDate: '', color: '',
      ...(index % 2 ? { startTime: '09:30' } : {}),
    }));
    const upcoming = upcomingEvents(events, NOW, 7, 3);
    expect(upcoming).toHaveLength(3);
    expect(upcoming[0].date).toBe('2026-12-24');
    expect(upcoming.map((item) => item.title)).toEqual(['Sự kiện 0', 'Sự kiện 2', 'Sự kiện 1']);
    expect(upcomingEvents([{ id: 'past', userId: 'u', title: 'Quá khứ', description: '', startDate: '2026-12-20', endDate: '', color: '' }], NOW)).toEqual([]);
  });

  it('builds a numbers-only Vietnamese prompt with the required sections', () => {
    const stats = computeWeeklyStats({ ...empty, transactions: [tx({ amount: 50_000, date: '2026-12-22' })] }, RANGE, NOW);
    const prompt = weeklyDigestPrompt(stats, RANGE);
    expect(prompt).toContain('ĐÁNH GIÁ TUẦN');
    expect(prompt).toContain('## Điểm sáng');
    expect(prompt).toContain('## Cần chú ý');
    expect(prompt).toContain('## Gợi ý cho tuần tới');
    expect(prompt).toContain('2026-12-21 đến 2026-12-27');
    expect(prompt).toContain('"expense":50000');
    expect(prompt).toContain('không bịa thêm');
    expect(prompt).not.toContain('title'); // no row titles leak into the prompt
  });
});
