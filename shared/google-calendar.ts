export const GOOGLE_CALENDAR_PAST_DAYS = 90;
export const GOOGLE_CALENDAR_FUTURE_DAYS = 365;
export const GOOGLE_CALENDAR_COLOR = '#4285f4';

export interface GoogleCalendarStatus {
  configured: boolean;
  connected: boolean;
  googleEmail?: string;
  calendarId?: string;
  calendarName?: string;
  timeZone?: string;
  lastSyncedAt?: string | null;
  lastError?: string | null;
}

export interface GoogleCalendarSyncResult extends GoogleCalendarStatus {
  synced: number;
  removed: number;
}

export interface GoogleCalendarConnectResult { url: string }
