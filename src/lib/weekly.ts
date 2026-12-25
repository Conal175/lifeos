import type { Activity, Event, Habit, Journal, Task, Transaction } from '../types';
import { summarizeTransactions } from '../utils/finance';

/** Monday–Sunday week range as YYYY-MM-DD, anchored to the Vietnam timezone (UTC+7, no DST). */
export interface WeekRange { start: string; end: string }

export interface WeeklyInput {
  tasks: Task[];
  transactions: Transaction[];
  journal: Journal[];
  habits: Habit[];
  activities: Activity[];
  events: Event[];
}

/** Every field is a plain number so the whole object can be stored as jsonb. */
export interface WeeklyStats {
  tasksDone: number;
  tasksCreated: number;
  tasksOverdue: number;
  tasksRemaining: number;
  income: number;
  expense: number;
  net: number;
  savingsRate: number;
  prevIncome: number;
  prevExpense: number;
  expenseDeltaPct: number | null;
  journalEntries: number;
  journalMoodAvg: number;
  habitsActive: number;
  habitDays: number;
  habitMaxStreak: number;
  activitiesTracked: number;
  activityDaysHit: number;
  eventsInWeek: number;
}

export interface UpcomingEvent { title: string; date: string; time?: string }

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

function dayNumber(date: Date): number {
  return Math.floor((date.getTime() + VN_OFFSET_MS) / DAY_MS);
}

function isoFromDayNumber(value: number): string {
  return new Date(value * DAY_MS).toISOString().slice(0, 10);
}

function dayNumberFromIso(iso: string): number {
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
}

export function todayIso(now: Date = new Date()): string {
  return isoFromDayNumber(dayNumber(now));
}

/** Week containing `now` (Monday start), shifted by `offsetWeeks` (negative = past). */
export function weekRangeFor(now: Date = new Date(), offsetWeeks = 0): WeekRange {
  const day = dayNumber(now);
  const weekday = (new Date(day * DAY_MS).getUTCDay() + 6) % 7; // Monday = 0
  const monday = day - weekday + offsetWeeks * 7;
  return { start: isoFromDayNumber(monday), end: isoFromDayNumber(monday + 6) };
}

/** Whole weeks between two Monday-start dates (target before anchor → negative). */
export function weeksBetween(anchorStart: string, targetStart: string): number {
  return Math.round((dayNumberFromIso(targetStart) - dayNumberFromIso(anchorStart)) / 7);
}

function dayOf(value?: string | null): string {
  return value ? value.slice(0, 10) : '';
}

function inRange(value: string | undefined | null, range: WeekRange): boolean {
  const iso = dayOf(value);
  return Boolean(iso) && iso >= range.start && iso <= range.end;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Aggregate one week of life data. Pure: no network, no clock beyond `now`. */
export function computeWeeklyStats(input: WeeklyInput, range: WeekRange, now: Date = new Date()): WeeklyStats {
  const today = todayIso(now);
  const effectiveEnd = range.end < today ? range.end : today;
  const previous: WeekRange = {
    start: isoFromDayNumber(dayNumberFromIso(range.start) - 7),
    end: isoFromDayNumber(dayNumberFromIso(range.start) - 1),
  };

  const isDone = (task: Task) => task.completed === true || task.status === 'done';
  const doneBy = (task: Task, cutoff: string) => isDone(task) && (!task.completedAt || dayOf(task.completedAt) <= cutoff);

  const tasksDone = input.tasks.filter((task) => {
    const completedOn = dayOf(task.completedAt);
    return doneBy(task, effectiveEnd) && Boolean(completedOn) && completedOn >= range.start && completedOn <= effectiveEnd;
  }).length;
  const tasksCreated = input.tasks.filter((task) => inRange(task.createdAt, range)).length;
  const tasksOverdue = input.tasks.filter((task) => Boolean(task.dueDate) && task.dueDate < effectiveEnd && !doneBy(task, effectiveEnd)).length;
  const tasksRemaining = input.tasks.filter((task) => !isDone(task)).length;

  const weekMoney = summarizeTransactions(input.transactions.filter((transaction) => inRange(transaction.date, range)));
  const prevMoney = summarizeTransactions(input.transactions.filter((transaction) => inRange(transaction.date, previous)));
  const expenseDeltaPct = prevMoney.expense > 0 ? round1(((weekMoney.expense - prevMoney.expense) / prevMoney.expense) * 100) : null;

  const weekEntries = input.journal.filter((entry) => inRange(entry.date, range));
  const moods = weekEntries.map((entry) => entry.mood).filter((mood): mood is number => typeof mood === 'number' && mood > 0);

  const habitDays = input.habits.reduce((total, habit) => total + (habit.completedDates || []).filter((date) => inRange(date, range)).length, 0);
  const habitsActive = input.habits.filter((habit) => (habit.completedDates || []).some((date) => inRange(date, range))).length;
  const habitMaxStreak = input.habits.reduce((max, habit) => Math.max(max, habit.streak || 0), 0);

  const activitiesTracked = input.activities.filter((activity) => (activity.logs || []).some((log) => inRange(log.date, range))).length;
  const activityDaysHit = input.activities.reduce((total, activity) => {
    if (!activity.targetPerDay || activity.targetPerDay <= 0) return total;
    return total + (activity.logs || []).filter((log) => inRange(log.date, range) && log.value >= activity.targetPerDay).length;
  }, 0);

  const eventsInWeek = input.events.filter((event) => inRange(event.startDate, range)).length;

  return {
    tasksDone,
    tasksCreated,
    tasksOverdue,
    tasksRemaining,
    income: weekMoney.income,
    expense: weekMoney.expense,
    net: weekMoney.net,
    savingsRate: round1(weekMoney.savingsRate),
    prevIncome: prevMoney.income,
    prevExpense: prevMoney.expense,
    expenseDeltaPct,
    journalEntries: weekEntries.length,
    journalMoodAvg: moods.length ? round1(moods.reduce((sum, mood) => sum + mood, 0) / moods.length) : 0,
    habitsActive,
    habitDays,
    habitMaxStreak,
    activitiesTracked,
    activityDaysHit,
    eventsInWeek,
  };
}

/** Next `days` days of events (from `now`), earliest first, capped for display. */
export function upcomingEvents(events: Event[], now: Date = new Date(), days = 7, limit = 6): UpcomingEvent[] {
  const from = todayIso(now);
  const to = isoFromDayNumber(dayNumber(now) + days);
  return events
    .filter((event) => {
      const iso = dayOf(event.startDate);
      return Boolean(iso) && iso >= from && iso <= to;
    })
    .sort((left, right) => {
      const byDate = dayOf(left.startDate).localeCompare(dayOf(right.startDate));
      if (byDate) return byDate;
      const leftTime = (left as Event & { startTime?: string; start_time?: string }).startTime || (left as Event & { startTime?: string; start_time?: string }).start_time || '';
      const rightTime = (right as Event & { startTime?: string; start_time?: string }).startTime || (right as Event & { startTime?: string; start_time?: string }).start_time || '';
      return String(leftTime).localeCompare(String(rightTime));
    })
    .slice(0, limit)
    .map((event) => {
      const time = (event as Event & { startTime?: string; start_time?: string }).startTime || (event as Event & { startTime?: string; start_time?: string }).start_time;
      return { title: event.title, date: dayOf(event.startDate), ...(time ? { time: String(time).slice(0, 5) } : {}) };
    });
}

/** Weekly digest prompt. Numbers only — titles and private content never leave the browser. */
export function weeklyDigestPrompt(stats: WeeklyStats, range: WeekRange): string {
  return [
    'Bạn là trợ lý Life OS. Viết bản ĐÁNH GIÁ TUẦN bằng Markdown tiếng Việt, thân thiện, tối đa 220 từ.',
    'Chỉ dùng số liệu tổng hợp bên dưới — không bịa thêm số liệu, không tự nhận truy cập dữ liệu khác, không hỏi lại.',
    `Khoảng thời gian: ${range.start} đến ${range.end} (tuần thứ Hai đến Chủ Nhật).`,
    'Cấu trúc bắt buộc:',
    '## Điểm sáng — 2-3 ghi nhận tích cực từ số liệu.',
    '## Cần chú ý — 1-2 vấn đề nếu số liệu cho thấy (nếu không có thì ghi "Không có gì đáng lo").',
    '## Gợi ý cho tuần tới — đúng 3 việc cụ thể, mỗi việc tối đa 1 dòng, dựa trên số liệu (ví dụ giảm chi, chốt việc quá hạn).',
    `Số liệu tuần (JSON): ${JSON.stringify(stats)}`,
  ].join('\n');
}

export function formatWeekLabel(range: WeekRange): string {
  const start = range.start.slice(8, 10);
  const end = range.end.slice(8, 10);
  const month = range.end.slice(5, 7);
  const year = range.end.slice(0, 4);
  return `${start}/${month} – ${end}/${month}/${year}`;
}

export function hasAnyActivity(stats: WeeklyStats): boolean {
  return (Object.keys(stats) as (keyof WeeklyStats)[]).some((key) => {
    const value = stats[key];
    if (key === 'expenseDeltaPct') return false;
    return typeof value === 'number' && value !== 0;
  });
}
