// Type definitions for the application
import type { AiDataAccess, AiPreferences, AiWriteAccess } from '../../shared/ai-settings';
import type { InvestmentTerms, InvestmentType } from '../../shared/investments';

export interface User {
  id: string;
  email: string;
  name: string;
  avatar: number;
  notifications: {
    email: boolean;
    push: boolean;
    reminders: boolean;
  };
  settings: {
    theme: 'light' | 'dark';
    language: 'vi' | 'en' | 'zh';
    currency: string;
    fiscalYearStart: number;
    ai?: AiPreferences;
    aiDataAccess?: AiDataAccess;
    aiWriteAccess?: Partial<AiWriteAccess>;
  };
  hasSeenDemo?: boolean; // Flag to track if user has seen demo data
}

export type TransactionType = 'income' | 'expense' | 'transfer';
export type TransferDirection = 'deposit' | 'withdraw' | 'debt_payment' | 'debt_collection';

export interface Transaction {
  id: string;
  userId: string;
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  tags: string[];
  date: string;
  /** Optional Vietnam wall-clock time; legacy and source-linked records may only have a date. */
  time?: string | null;
  transferDirection?: TransferDirection | null;
  savingsMovementId?: string | null;
  debtPaymentId?: string | null;
}

export interface Budget {
  id: string;
  userId: string;
  name: string;
  category: string;
  limit: number;
  spent: number;
  period: 'week' | 'month';
  startDate: string;
}

export interface Debt {
  id: string;
  userId: string;
  type: 'owe' | 'owed';
  amount: number;
  person: string;
  description: string;
  dueDate: string;
  completed: boolean;
  paidAmount?: number;
}

export interface DebtPayment {
  id: string;
  userId: string;
  debtId: string;
  amount: number;
  date: string;
  createdAt: string;
}

export interface SavingsMovement {
  id: string;
  userId: string;
  goalId: string;
  direction: 'deposit' | 'withdraw';
  amount: number;
  date: string;
  createdAt: string;
}

export interface Investment extends InvestmentTerms {
  id: string;
  userId: string;
  name: string;
  type: InvestmentType;
  quantity: number;
  avgPrice: number;
  currentPrice: number;
}

export interface SavingsGoal {
  id: string;
  userId: string;
  name: string;
  icon: string;
  target: number;
  current: number;
  deadline: string;
  color: string;
}

export interface Task {
  id: string;
  userId: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'review' | 'done';
  completed: boolean;
  subtasks: Subtask[];
  dueDate: string;
  createdAt: string;
  completedAt?: string | null;
  category: string;
  assignee?: string;
  estimatedHours?: number;
}

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
  status: 'todo' | 'in_progress' | 'done';
  assignee?: string;
  dueDate?: string;
  startTime?: string; // Bổ sung giờ bắt đầu
  endTime?: string;   // Bổ sung giờ kết thúc
  priority?: 'low' | 'medium' | 'high' | 'urgent'; // Bổ sung mức độ ưu tiên
  estimatedHours?: number;
  actualHours?: number;
  note?: string;
}

export interface Event {
  id: string;
  userId: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  color: string;
  recurring?: string | null;
  isTask?: boolean;
  taskId?: string;
  googleCalendarId?: string | null;
  googleEventId?: string | null;
  googleHtmlLink?: string | null;
  googleReadOnly?: boolean;
  googleEtag?: string | null;
  googleOrigin?: 'imported' | 'lifeos' | null;
  googleCalendarName?: string | null;
  googleAccessRole?: string | null;
  googleRecurringEventId?: string | null;
  googleRecurrence?: string[] | null;
  googleOriginalStart?: string | null;
  googleEventType?: string | null;
  googleColorId?: string | null;
  googleConferenceLink?: string | null;
  googleData?: Record<string, unknown> | null;
  googleStatus?: string | null;
  googleGenerated?: boolean;
  location?: string | null;
  attendees?: import('../../shared/google-calendar').GoogleCalendarAttendee[];
  reminders?: import('../../shared/google-calendar').GoogleCalendarReminders | null;
  transparency?: 'opaque' | 'transparent' | null;
  visibility?: 'default' | 'public' | 'private' | 'confidential' | null;
  guestsCanInviteOthers?: boolean | null;
  guestsCanModify?: boolean | null;
  guestsCanSeeOtherGuests?: boolean | null;
  attachments?: import('../../shared/google-calendar').GoogleCalendarAttachment[];
}

export interface Goal {
  id: string;
  userId: string;
  title: string;
  category: string;
  milestones: Milestone[];
  deadline: string | null;
}

export interface Milestone {
  id: string;
  title: string;
  completed: boolean;
}

export interface Habit {
  id: string;
  userId: string;
  name: string;
  icon: string;
  color: string;
  streak: number;
  completedDates: string[];
  frequency?: 'daily' | 'weekly';
}

export interface Activity {
  id: string;
  userId: string;
  name: string;
  icon: string;
  color: string;
  unit: string;
  targetPerDay: number;
  logs: ActivityLog[];
}

export interface ActivityLog {
  date: string;
  value: number;
  note?: string;
}

export interface Note {
  id: string;
  userId: string;
  title: string;
  content: string;
  color: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Journal {
  id: string;
  userId: string;
  date: string;
  content: string;
  mood?: number | null;
  attachments: string[];
  locked: boolean;
  weight?: number | null;
  sleepHours?: number | null;
  createdAt?: string;
  completedHabits?: string[]; // habit IDs completed that day
}

export interface Notification {
  id: string;
  userId: string;
  type: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface WeeklyReview {
  id: string;
  userId: string;
  weekStart: string;
  weekEnd: string;
  stats: Record<string, number | null>;
  digest?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

// Storage mode type
export type StorageMode = 'local' | 'cloud';
