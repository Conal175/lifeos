export const GOOGLE_CALENDAR_PAST_DAYS = 90;
export const GOOGLE_CALENDAR_FUTURE_DAYS = 365;
export const GOOGLE_CALENDAR_COLOR = '#4285f4';
export const GOOGLE_CALENDAR_READ_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
export const GOOGLE_CALENDAR_EDIT_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const GOOGLE_CALENDAR_SCOPES = ['openid', 'email', GOOGLE_CALENDAR_READ_SCOPE, GOOGLE_CALENDAR_EDIT_SCOPE];

export interface GoogleCalendarStatus {
  configured: boolean;
  connected: boolean;
  canEdit?: boolean;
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

export interface GoogleCalendarEventPatch {
  eventId: string;
  title?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  allDay?: boolean;
  etag?: string | null;
}

export interface GoogleCalendarUpdateResult extends GoogleCalendarStatus { updated: boolean }
export interface GoogleCalendarConnectResult { url: string }
