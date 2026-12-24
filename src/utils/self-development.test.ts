import { describe, expect, it } from 'vitest';
import type { Activity, Goal, Habit } from '../types';
import { activityLogsAfterValue, dailyDates, dailyDone, dailyFilterMatches, dailyStreak, developmentMatches, developmentNameKey, developmentNumber, developmentTab, groupDailyItems, goalProgress, habitDatesAfterToggle, habitDone, legacyDailyFilter, metricGroups, metricNote, metricValue, parseMilestones, relatedGoals, uniqueDevelopmentTitles, validDevelopmentDate, weekDates } from './self-development';

const habit = (id: string, name: string, completedDates: string[] = []): Habit => ({ id, userId: 'user', name, icon: '📖', color: '#6366f1', frequency: 'daily', streak: 0, completedDates });
const activity = (id: string, name: string, unit = 'trang', targetPerDay = 30, logs: Activity['logs'] = []): Activity => ({ id, userId: 'user', name, icon: '📚', color: '#3b82f6', unit, targetPerDay, logs });
const goal = (title: string, milestones: Goal['milestones'] = []): Goal => ({ id: 'goal', userId: 'user', title, category: 'Cá nhân', deadline: '2026-12-31', milestones });

describe('unified self-development data', () => {
  it('groups equivalent names across tables without deleting or double-counting raw records', () => {
    const habits = [habit('h1', 'Đọc sách', ['2026-12-20', '2026-12-21']), habit('h2', ' doc   SACH ', ['2026-12-21'])];
    const activities = [activity('a1', 'Đọc sách', 'trang', 30, [{ date: '2026-12-19', value: 10 }, { date: '2026-12-21', value: 20 }]), activity('a2', 'DOC SACH', 'trang', 40, [{ date: '2026-12-21', value: 25 }]), activity('a3', 'Đọc sách', 'phút', 15, [{ date: '2026-12-21', value: 10 }])];
    const groups = groupDailyItems(habits, activities); expect(groups).toHaveLength(1);
    const group = groups[0]; expect(group.habits).toHaveLength(2); expect(group.activities).toHaveLength(3);
    expect(dailyDates(group)).toEqual(['2026-12-19', '2026-12-20', '2026-12-21']); expect(dailyStreak(group, '2026-12-21')).toBe(3); expect(dailyStreak(group, '2026-12-22')).toBe(3); expect(dailyStreak(group, '2026-12-23')).toBe(0);
    expect(metricGroups(group).map(metric => [metric.unit, metric.target])).toEqual([['trang', 40], ['phút', 15]]); expect(metricValue(metricGroups(group)[0], '2026-12-21')).toBe(25); expect(metricValue(metricGroups(group)[1], '2026-12-21')).toBe(10);
    expect(habits[0].completedDates).toHaveLength(2); expect(activities[0].logs).toHaveLength(2);
  });

  it('keeps unnamed legacy records visible instead of dropping them', () => {
    const groups = groupDailyItems([habit('h1', '')], [activity('a1', '!!!')]); expect(groups).toHaveLength(2); expect(groups.some(group => group.name === 'Mục chưa đặt tên')).toBe(true); expect(groups.some(group => group.name === '!!!')).toBe(true);
  });

  it('normalizes accents and punctuation, supports search, and keeps legacy tabs useful', () => {
    expect(developmentNameKey('  Đọc   SÁCH! ')).toBe('doc sach'); expect(developmentMatches('Đọc sách mỗi ngày', 'doc sach')).toBe(true); expect(developmentMatches('Thiền', 'doc')).toBe(false);
    expect(developmentTab(null)).toBe('daily'); expect(developmentTab('goals')).toBe('goals'); expect(developmentTab('activities')).toBe('daily'); expect(developmentTab('habits')).toBe('daily'); expect(legacyDailyFilter('activities')).toBe('metric'); expect(legacyDailyFilter('habits')).toBe('check');
  });

  it('filters combined groups by status and mode without hiding mixed items from either mode', () => {
    const group = groupDailyItems([habit('h', 'Đọc sách')], [activity('a', 'Đọc sách', 'trang', 30, [{ date: '2026-12-21', value: 5 }])])[0];
    expect(dailyDone(group, '2026-12-21')).toBe(true); expect(habitDone(group, '2026-12-21')).toBe(false);
    expect(dailyFilterMatches(group, 'done', '2026-12-21')).toBe(true); expect(dailyFilterMatches(group, 'pending', '2026-12-21')).toBe(false); expect(dailyFilterMatches(group, 'check', '2026-12-21')).toBe(true); expect(dailyFilterMatches(group, 'metric', '2026-12-21')).toBe(true);
    expect(dailyFilterMatches(group, 'pending', '2026-12-22')).toBe(true);
  });

  it('preserves unrelated history, deduplicates dates and updates only the selected metric date', () => {
    const source = activity('a', 'Đọc sách', 'trang', 30, [{ date: '2026-12-20', value: 10, note: 'Cũ' }, { date: '2026-12-21', value: 15, note: 'Ghi chú' }]);
    expect(activityLogsAfterValue(source, '2026-12-21', 25)).toEqual([{ date: '2026-12-20', value: 10, note: 'Cũ' }, { date: '2026-12-21', value: 25, note: 'Ghi chú' }]);
    expect(activityLogsAfterValue(source, '2026-12-21', 0)).toEqual([{ date: '2026-12-20', value: 10, note: 'Cũ' }]);
    expect(activityLogsAfterValue(source, '2026-12-22', 5, 'Mới')).toEqual([{ date: '2026-12-20', value: 10, note: 'Cũ' }, { date: '2026-12-21', value: 15, note: 'Ghi chú' }, { date: '2026-12-22', value: 5, note: 'Mới' }]);
    expect(habitDatesAfterToggle(habit('h', 'Đọc sách', ['2026-12-20', '2026-12-21', '2026-12-21']), '2026-12-21', true)).toEqual(['2026-12-20', '2026-12-21']);
    expect(habitDatesAfterToggle(habit('h', 'Đọc sách', ['2026-12-20', '2026-12-21']), '2026-12-21', false)).toEqual(['2026-12-20']);
    expect(metricNote(metricGroups(groupDailyItems([], [source])[0])[0], '2026-12-21')).toBe('Ghi chú');
  });

  it('links goals by title or milestone and preserves completed milestone identities', () => {
    const group = groupDailyItems([habit('h', 'Đọc sách')], [])[0]; const byTitle = goal('Đọc sách'); const byMilestone = goal('Học tập', [{ id: 'm', title: 'Đọc sách', completed: true }]);
    expect(relatedGoals(group, [byTitle, byMilestone, goal('Thiền')])).toEqual([byTitle, byMilestone]);
    expect(goalProgress(byMilestone)).toEqual({ done: 1, total: 1, percent: 100 });
    expect(parseMilestones('Đọc sách\nĐọc sách\nThiền', byMilestone.milestones, 'goal')).toEqual([{ id: 'm', title: 'Đọc sách', completed: true }, { id: expect.any(String), title: 'Thiền', completed: false }]);
    expect(uniqueDevelopmentTitles(['Đọc sách', 'doc sach', 'Thiền'], ['ĐỌC SÁCH'])).toEqual(['Thiền']);
  });

  it('validates dates and numeric values and presents the week oldest to newest', () => {
    expect(validDevelopmentDate('2026-02-29')).toBe(false); expect(validDevelopmentDate('2024-02-29')).toBe(true); expect(validDevelopmentDate('2026-12-21T12:00:00')).toBe(false);
    expect(developmentNumber('0', true)).toBe(0); expect(developmentNumber('0')).toBeNull(); expect(developmentNumber('1.23')).toBe(1.23); expect(developmentNumber('1.234')).toBeNull(); expect(developmentNumber('Infinity')).toBeNull(); expect(developmentNumber('99999999.99')).toBe(99999999.99);
    expect(weekDates('2026-12-21')).toEqual(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21']);
  });
});
