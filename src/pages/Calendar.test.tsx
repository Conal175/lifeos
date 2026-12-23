import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarPage } from './Calendar';
import { format } from 'date-fns';
import { todayDate } from '../utils/date';

const addRecord = vi.fn(); const updateRecord = vi.fn(); const deleteRecord = vi.fn(); let eventRows: any[] = []; let currentUserId = 'user-1';
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: currentUserId } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'events' ? eventRows : [], isLoading: false, addRecord, updateRecord, deleteRecord, error: null, mutationError: null, isSaving: false, refetch: vi.fn() }) }));
vi.mock('../components/GoogleCalendarSync', () => ({ GoogleCalendarSync: () => null }));

afterEach(() => { cleanup(); addRecord.mockReset(); updateRecord.mockReset(); deleteRecord.mockReset(); eventRows = []; currentUserId = 'user-1'; delete (window as any).matchMedia; });

describe('Calendar form', () => {
  it('always exposes a Google connection shortcut beside the Calendar title', () => {
    render(<CalendarPage />);
    const shortcut = screen.getByRole('button', { name: 'Kết nối / đồng bộ Google' });
    expect(shortcut.getAttribute('aria-controls')).toBe('google-calendar-sync');
    fireEvent.click(shortcut);
  });

  it('defaults to day on mobile and creates from a single blank-slot tap', () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockImplementation(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
    render(<CalendarPage />);
    expect(screen.getByRole('button', { name: 'Ngày' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: `Thêm sự kiện ${format(todayDate(), 'dd/MM')} lúc 10:00` }));
    expect((screen.getByLabelText('Giờ bắt đầu') as HTMLInputElement).value).toBe('10:00');
    expect((screen.getByLabelText('Giờ kết thúc') as HTMLInputElement).value).toBe('11:00');
    fireEvent.change(screen.getByLabelText('Giờ bắt đầu'), { target: { value: '12:00' } });
    expect((screen.getByLabelText('Giờ kết thúc') as HTMLInputElement).value).toBe('13:00');
  });

  it('shows imported Google events as read-only and leaves them out of the editable form', () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'google', title: 'Họp Google', startDate: `${day}T10:00`, endDate: `${day}T11:00`, color: '#4285f4', googleEventId: 'g1', googleReadOnly: true, googleHtmlLink: 'https://calendar.google.com/event' }];
    render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); fireEvent.click(screen.getAllByText('Họp Google')[0]);
    expect(screen.getByRole('dialog', { name: 'Sự kiện Google Calendar' })).toBeTruthy(); expect(screen.getByText('Google Calendar · Chỉ đọc')).toBeTruthy(); expect(screen.getByRole('link', { name: 'Mở trong Google Calendar' }).getAttribute('href')).toBe('https://calendar.google.com/event'); expect(screen.queryByPlaceholderText('VD: Họp dự án...')).toBeNull(); expect(updateRecord).not.toHaveBeenCalled(); expect(deleteRecord).not.toHaveBeenCalled();
  });

  it('clears a Google detail dialog when the Life OS account changes', () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'google', title: 'Họp A', startDate: `${day}T10:00`, endDate: `${day}T11:00`, color: '#4285f4', googleEventId: 'g1' }];
    const view = render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); fireEvent.click(screen.getAllByText('Họp A')[0]); expect(screen.getByRole('dialog')).toBeTruthy(); currentUserId = 'user-2'; eventRows = []; view.rerender(<CalendarPage />); expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('places Google all-day events in a separate strip without blocking timed slots', () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'google', title: 'Nghỉ Google', startDate: day, endDate: day, color: '#4285f4', googleEventId: 'g1', googleReadOnly: true }];
    render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); expect(screen.getByRole('button', { name: 'Nghỉ Google Cả ngày' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `Thêm sự kiện ${format(todayDate(), 'dd/MM')} lúc 10:00` })); expect(screen.getByPlaceholderText('VD: Họp dự án...')).toBeTruthy();
  });

  it('keeps the event and modal open when the network save fails', async () => {
    addRecord.mockResolvedValue(false);
    render(<CalendarPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Sự kiện' }));
    fireEvent.change(screen.getByPlaceholderText('VD: Họp dự án...'), { target: { value: 'Họp thử' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu sự kiện' }));
    await waitFor(() => expect(addRecord).toHaveBeenCalledOnce());
    expect((screen.getByPlaceholderText('VD: Họp dự án...') as HTMLInputElement).value).toBe('Họp thử');
    expect(screen.getByRole('button', { name: 'Lưu sự kiện' })).toBeTruthy();
  });
});
