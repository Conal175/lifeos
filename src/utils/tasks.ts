import type { Subtask, Task } from '../types';
import { calendarDate, getLocalDateString, isDateOverdue, parseLocalDate } from './date';

export type TaskTimeFilter = 'all' | 'today' | 'overdue' | 'upcoming';
export type TaskSort = 'focus' | 'priority' | 'dueDate' | 'status' | 'title';
export type TaskState = { status?: Task['status']; completed?: boolean; completedAt?: string | null; subtasks?: Subtask[] };
export type TaskStatePatch = Pick<Task, 'status' | 'completed' | 'completedAt' | 'subtasks'>;

export const taskIsDone = (task: Pick<TaskState, 'completed' | 'status'>): boolean => Boolean(task.completed || task.status === 'done');
export const subtaskIsDone = (subtask: Pick<Subtask, 'completed' | 'status'>): boolean => Boolean(subtask.completed || subtask.status === 'done');

export function taskProgress(task: Pick<TaskState, 'completed' | 'status' | 'subtasks'>) {
  const total = task.subtasks?.length || 0;
  const completed = task.subtasks?.filter(subtaskIsDone).length || 0;
  return { completed, total, percent: total ? Math.round(completed / total * 100) : taskIsDone(task) ? 100 : 0 };
}

export function taskStatusPatch(task: TaskState, status: Task['status'], now = new Date().toISOString()): TaskStatePatch {
  const subtasks = task.subtasks || [];
  const wasDone = taskIsDone(task);
  const completed = status === 'done';
  const reset = !completed && (wasDone || subtasks.length > 0 && subtasks.every(subtaskIsDone));
  return {
    status, completed, completedAt: completed ? task.completedAt || now : null,
    subtasks: completed || reset ? subtasks.map(subtask => ({ ...subtask, completed, status: completed ? 'done' : 'todo' })) : subtasks,
  };
}

/** Recompute parent completion after changing its steps; preserve explicit status when there are no steps. */
export function taskSubtasksPatch(task: TaskState, subtasks: Subtask[], now = new Date().toISOString()): TaskStatePatch {
  if (!subtasks.length) return { subtasks, status: taskIsDone(task) ? 'done' : task.status || 'todo', completed: taskIsDone(task), completedAt: taskIsDone(task) ? task.completedAt || now : null };
  const allDone = subtasks.every(subtaskIsDone);
  if (allDone) return { subtasks, status: 'done', completed: true, completedAt: task.completedAt || now };
  const inProgress = subtasks.some(subtask => subtaskIsDone(subtask) || subtask.status === 'in_progress');
  const status = inProgress ? 'in_progress' : task.status === 'review' ? 'review' : 'todo';
  return { subtasks, status, completed: false, completedAt: null };
}

export function taskMatchesTime(task: Pick<Task, 'dueDate' | 'completed' | 'status'>, filter: TaskTimeFilter, today = getLocalDateString()): boolean {
  if (filter === 'all') return true;
  if (taskIsDone(task)) return false;
  const due = task.dueDate ? calendarDate(task.dueDate) : '';
  if (filter === 'today') return due === today;
  if (filter === 'overdue') return isDateOverdue(due, today);
  return Boolean(due && due > today);
}

export function taskDueLabel(dueDate: string | null | undefined, done = false, today = getLocalDateString()): { text: string; title: string; tone: 'overdue' | 'today' | 'future' | 'muted' } {
  if (!dueDate) return { text: 'Không có hạn', title: 'Không có hạn', tone: 'muted' };
  const date = calendarDate(dueDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || calendarDate(parseLocalDate(date)) !== date) return { text: 'Không có hạn', title: 'Không có hạn', tone: 'muted' };
  const [year, month, day] = date.split('-');
  const short = `${day}/${month}`;
  const full = `${short}/${year}`;
  const next = parseLocalDate(today); next.setDate(next.getDate() + 1);
  const tomorrow = calendarDate(next);
  if (date === today) return { text: `Hôm nay · ${short}`, title: full, tone: done ? 'muted' : 'today' };
  if (date < today) {
    const days = Math.round((Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10))) - Date.UTC(Number(year), Number(month) - 1, Number(day))) / 86_400_000);
    return { text: `Quá hạn ${days} ngày · ${year === today.slice(0, 4) ? short : full}`, title: full, tone: done ? 'muted' : 'overdue' };
  }
  if (date === tomorrow) return { text: `Ngày mai · ${short}`, title: full, tone: done ? 'muted' : 'future' };
  return { text: year === today.slice(0, 4) ? short : full, title: full, tone: done ? 'muted' : 'future' };
}

const priorityRank = { urgent: 0, high: 1, medium: 2, low: 3 };
const statusRank = { todo: 0, in_progress: 1, review: 2, done: 3 };
const priority = (task: Task): number => priorityRank[task.priority] ?? 2;
const due = (task: Task): string => task.dueDate ? calendarDate(task.dueDate) : '';
function focus(task: Task, today: string): number {
  if (taskIsDone(task)) return 4;
  if (!due(task)) return 3;
  if (isDateOverdue(due(task), today)) return 0;
  if (due(task) === today) return 1;
  return 2;
}

export function compareTasks(left: Task, right: Task, sort: TaskSort, order: 'asc' | 'desc', today = getLocalDateString()): number {
  if (sort === 'focus') {
    const group = focus(left, today) - focus(right, today);
    if (group) return group * (order === 'asc' ? 1 : -1);
    const dates = focus(left, today) === 0 || focus(left, today) === 2 ? due(left).localeCompare(due(right)) : 0;
    if (dates) return dates * (order === 'asc' ? 1 : -1);
    return (priority(left) - priority(right) || left.title.localeCompare(right.title, 'vi')) * (order === 'asc' ? 1 : -1);
  }
  let result = 0;
  if (sort === 'priority') result = priority(left) - priority(right);
  if (sort === 'status') result = statusRank[left.status || 'todo'] - statusRank[right.status || 'todo'];
  if (sort === 'title') result = left.title.localeCompare(right.title, 'vi');
  if (sort === 'dueDate') {
    if (!left.dueDate && right.dueDate) return 1;
    if (left.dueDate && !right.dueDate) return -1;
    result = (left.dueDate ? parseLocalDate(left.dueDate).getTime() : 0) - (right.dueDate ? parseLocalDate(right.dueDate).getTime() : 0);
  }
  return result * (order === 'asc' ? 1 : -1);
}
