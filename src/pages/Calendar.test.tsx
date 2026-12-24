import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarPage } from './Calendar';
import { format } from 'date-fns';
import { todayDate } from '../utils/date';
import { GoogleCalendarRequestError, deleteGoogleCalendarEvent, updateGoogleCalendarEvent } from '../lib/google-calendar';
import type { GoogleCalendarStatus } from '../../shared/google-calendar';

const addRecord = vi.fn(); const updateRecord = vi.fn(); const deleteRecord = vi.fn(); const refetchEvents = vi.fn(); const refetchTasks = vi.fn(); let eventRows: any[] = []; let currentUserId = 'user-1'; let googleStatus: GoogleCalendarStatus | null = { configured: true, connected: true, canEdit: true };
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: currentUserId } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'events' ? eventRows : [], isLoading: false, addRecord, updateRecord, deleteRecord, error: null, mutationError: null, isSaving: false, refetch: table === 'events' ? refetchEvents : refetchTasks }) }));
vi.mock('../components/GoogleCalendarSync', () => ({ GoogleCalendarSync: ({ onStatusChange }: { onStatusChange?: (status: GoogleCalendarStatus | null) => void }) => { useEffect(() => { onStatusChange?.(googleStatus); }, [onStatusChange]); return null; } }));
vi.mock('../lib/google-calendar', async importOriginal => ({ ...await importOriginal<object>(), updateGoogleCalendarEvent: vi.fn(), deleteGoogleCalendarEvent: vi.fn() }));

afterEach(() => { cleanup(); addRecord.mockReset(); updateRecord.mockReset(); deleteRecord.mockReset(); refetchEvents.mockReset(); refetchTasks.mockReset(); vi.mocked(updateGoogleCalendarEvent).mockReset(); vi.mocked(deleteGoogleCalendarEvent).mockReset(); eventRows = []; currentUserId = 'user-1'; googleStatus = { configured: true, connected: true, canEdit: true }; window.localStorage.clear(); delete (window as any).matchMedia; });

describe('Calendar form', () => {
  it('always exposes a Google connection shortcut beside the Calendar title', () => {
    render(<CalendarPage />);
    const shortcut = screen.getByRole('button', { name: 'Kết nối / đồng bộ Google' });
    expect(shortcut.getAttribute('aria-controls')).toBe('google-calendar-sync');
    fireEvent.click(shortcut);
  });

  it('renders early-morning and zero-duration Google events and identifies recurring instances', () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [
      { id: 'early', title: 'Sự kiện sáng sớm', startDate: `${day}T00:00`, endDate: `${day}T03:30`, color: '#4285f4', googleEventId: 'early', googleCalendarName: 'Lịch chính' },
      { id: 'point', title: 'Sự kiện tức thời', startDate: `${day}T21:55`, endDate: `${day}T21:55`, color: '#4285f4', googleEventId: 'point', googleRecurringEventId: 'series' },
    ];
    render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' }));
    expect(screen.getByRole('button', { name: `Thêm sự kiện ${format(todayDate(), 'dd/MM')} lúc 00:00` }).style.height).toBe('48px');
    expect(screen.getAllByText('Sự kiện sáng sớm')[0].closest('[title]')?.getAttribute('title')).toContain('Lịch chính');
    const point = screen.getAllByText('Sự kiện tức thời')[0]; expect(point.closest('[style]')?.getAttribute('style')).toContain('height: 20px'); expect(point.parentElement?.querySelector('svg')).toBeTruthy();
    fireEvent.click(point); const dialog = screen.getByRole('dialog', { name: 'Sự kiện Google Calendar' }); expect(within(dialog).getByText(/21:55/)).toBeTruthy(); expect(within(dialog).getByText('Sự kiện lặp trên Google')).toBeTruthy();
  });

  it('shows a Maps pin beside the location field and saves the address for a local event', async () => {
    addRecord.mockResolvedValue(true); render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Sự kiện' }));
    const field = screen.getByRole('textbox', { name: 'Địa điểm' }); expect(field.closest('details')).toBeNull(); expect(screen.queryByRole('link', { name: 'Mở Google Maps' })).toBeNull();
    fireEvent.change(field, { target: { value: '  12 Nguyễn Trãi, Hà Nội  ' } }); const link = screen.getByRole('link', { name: 'Mở Google Maps' }); expect(link.getAttribute('href')).toContain('query=12%20Nguy%E1%BB%85n%20Tr%C3%A3i%2C%20H%C3%A0%20N%E1%BB%99i'); expect(link.getAttribute('target')).toBe('_blank'); expect(link.getAttribute('rel')).toContain('noopener');
    fireEvent.change(screen.getByLabelText('Tiêu đề sự kiện'), { target: { value: 'Họp' } }); fireEvent.click(screen.getByRole('button', { name: 'Lưu sự kiện' })); await waitFor(() => expect(addRecord).toHaveBeenCalledWith(expect.objectContaining({ title: 'Họp', location: '12 Nguyễn Trãi, Hà Nội' })));
  });

  it('shows map pins on calendar events and a Maps link in Google details without opening the event when the pin is clicked', () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'google', title: 'Họp Google', startDate: `${day}T10:00`, endDate: `${day}T11:00`, color: '#4285f4', googleEventId: 'g1', location: 'Hà Nội' }];
    render(<CalendarPage />); const pin = screen.getByRole('link', { name: 'Mở Google Maps: Hà Nội' }); pin.addEventListener('click', event => event.preventDefault()); fireEvent.click(pin); expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); expect(screen.getAllByRole('link', { name: 'Mở Google Maps: Hà Nội' }).length).toBeGreaterThan(0); fireEvent.click(screen.getAllByText('Họp Google')[0]); const dialog = screen.getByRole('dialog', { name: 'Sự kiện Google Calendar' }); expect(within(dialog).getByRole('link', { name: 'Mở Google Maps' }).getAttribute('href')).toContain('query=H%C3%A0%20N%E1%BB%99i');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng sự kiện Google' })); fireEvent.click(screen.getByRole('button', { name: 'Tháng' })); expect(screen.getByRole('link', { name: 'Mở Google Maps: Hà Nội' })).toBeTruthy();
  });

  it('clears a local event location when it is removed', async () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'local', title: 'Họp cũ', startDate: `${day}T10:00`, endDate: `${day}T11:00`, color: '#6366f1', location: 'Hà Nội' }]; updateRecord.mockResolvedValue(true);
    render(<CalendarPage />); fireEvent.click(screen.getAllByText('Họp cũ')[0]); const field = screen.getByRole('textbox', { name: 'Địa điểm' }); expect((field as HTMLInputElement).value).toBe('Hà Nội'); fireEvent.change(field, { target: { value: '' } }); expect(screen.queryByRole('link', { name: 'Mở Google Maps' })).toBeNull(); fireEvent.click(screen.getByRole('button', { name: 'Cập nhật' })); await waitFor(() => expect(updateRecord).toHaveBeenCalledWith({ id: 'local', data: expect.objectContaining({ location: '' }) }));
  });

  it('allows editing a zero-duration Google event without resubmitting its schedule', async () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'point', title: 'Điểm mốc', startDate: `${day}T21:55`, endDate: `${day}T21:55`, color: '#4285f4', googleEventId: 'point', googleReadOnly: true }]; vi.mocked(updateGoogleCalendarEvent).mockResolvedValue({ configured: true, connected: true, updated: true });
    render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); fireEvent.click(screen.getAllByText('Điểm mốc')[0]); fireEvent.click(screen.getByRole('button', { name: 'Sửa sự kiện' })); fireEvent.change(screen.getByLabelText('Tiêu đề sự kiện'), { target: { value: 'Điểm mốc mới' } }); fireEvent.click(screen.getByRole('button', { name: 'Cập nhật' }));
    await waitFor(() => expect(updateGoogleCalendarEvent).toHaveBeenCalledWith({ eventId: 'point', title: 'Điểm mốc mới' }));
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

  it('shows imported Google details and offers editing when permission is granted', () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'google', title: 'Họp Google', startDate: `${day}T10:00`, endDate: `${day}T11:00`, color: '#4285f4', googleEventId: 'g1', googleReadOnly: true, googleHtmlLink: 'https://calendar.google.com/event' }];
    render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); fireEvent.click(screen.getAllByText('Họp Google')[0]);
    expect(screen.getByRole('dialog', { name: 'Sự kiện Google Calendar' })).toBeTruthy(); expect(screen.getByText('Google Calendar · Có thể sửa')).toBeTruthy(); expect(screen.getByRole('link', { name: 'Mở trong Google Calendar' }).getAttribute('href')).toBe('https://calendar.google.com/event'); expect(screen.getByRole('button', { name: 'Sửa sự kiện' })).toBeTruthy(); expect(screen.queryByPlaceholderText('VD: Họp dự án...')).toBeNull(); expect(updateRecord).not.toHaveBeenCalled(); expect(deleteRecord).not.toHaveBeenCalled();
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

  it('edits Google through the authenticated API and refreshes the event list', async () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'google', title: 'Họp Google', description: 'Cũ', startDate: `${day}T10:00`, endDate: `${day}T11:00`, color: '#4285f4', googleEventId: 'g1', googleReadOnly: true, googleEtag: '"v1"' }]; vi.mocked(updateGoogleCalendarEvent).mockResolvedValue({ configured: true, connected: true, canEdit: true, updated: true });
    render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); fireEvent.click(screen.getAllByText('Họp Google')[0]); fireEvent.click(screen.getByRole('button', { name: 'Sửa sự kiện' }));
    expect(screen.getByRole('dialog', { name: 'Sửa sự kiện Google Calendar' })).toBeTruthy(); expect(screen.queryByText('Phân loại màu sắc')).toBeNull(); fireEvent.change(screen.getByLabelText('Tiêu đề sự kiện'), { target: { value: 'Họp mới' } }); fireEvent.change(screen.getByLabelText('Ghi chú thêm'), { target: { value: 'Mới' } }); fireEvent.click(screen.getByRole('button', { name: 'Cập nhật' }));
    await waitFor(() => expect(updateGoogleCalendarEvent).toHaveBeenCalledWith({ eventId: 'g1', etag: '"v1"', title: 'Họp mới', description: 'Mới' })); expect(updateRecord).not.toHaveBeenCalled(); expect(refetchEvents).toHaveBeenCalledOnce(); expect(await screen.findByText('Đã cập nhật sự kiện trên Google Calendar.')).toBeTruthy(); expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('supports Google all-day editing without exposing time or recurrence controls', async () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'google', title: 'Nghỉ Google', startDate: day, endDate: day, color: '#4285f4', googleEventId: 'g1', googleReadOnly: true }]; vi.mocked(updateGoogleCalendarEvent).mockResolvedValue({ configured: true, connected: true, updated: true });
    render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); fireEvent.click(screen.getByRole('button', { name: 'Nghỉ Google Cả ngày' })); fireEvent.click(screen.getByRole('button', { name: 'Sửa sự kiện' }));
    expect((screen.getByRole('checkbox', { name: 'Cả ngày' }) as HTMLInputElement).checked).toBe(true); expect(screen.queryByLabelText('Giờ bắt đầu')).toBeNull(); expect(screen.queryByText('Lặp lại sự kiện')).toBeNull();
    fireEvent.change(screen.getByLabelText('Ngày kết thúc'), { target: { value: '2099-12-31' } }); fireEvent.click(screen.getByRole('button', { name: 'Cập nhật' })); await waitFor(() => expect(updateGoogleCalendarEvent).toHaveBeenCalledWith({ eventId: 'g1', allDay: true, startDate: day, endDate: '2099-12-31' }));
  });

  it('shows reauthorization for old read-only grants and keeps failed Google edits open', async () => {
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'google', title: 'Họp Google', startDate: `${day}T10:00`, endDate: `${day}T11:00`, color: '#4285f4', googleEventId: 'g1' }]; googleStatus = { configured: true, connected: true, canEdit: false };
    const view = render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); fireEvent.click(screen.getAllByText('Họp Google')[0]); expect(screen.getByText(/Kết nối hiện tại chỉ có quyền đọc/)).toBeTruthy(); expect(screen.getByRole('button', { name: 'Cấp quyền sửa' })).toBeTruthy(); expect(screen.queryByRole('button', { name: 'Sửa sự kiện' })).toBeNull(); fireEvent.click(screen.getByRole('button', { name: 'Đóng sự kiện Google' })); view.unmount();
    googleStatus = { configured: true, connected: true, canEdit: true }; vi.mocked(updateGoogleCalendarEvent).mockRejectedValue(new GoogleCalendarRequestError('Sự kiện đã thay đổi trên Google.', 'GOOGLE_CALENDAR_EVENT_CONFLICT', 409));
    render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); fireEvent.click(screen.getAllByText('Họp Google')[0]); fireEvent.click(screen.getByRole('button', { name: 'Sửa sự kiện' })); fireEvent.change(screen.getByLabelText('Tiêu đề sự kiện'), { target: { value: 'Thử' } }); fireEvent.click(screen.getByRole('button', { name: 'Cập nhật' })); expect(await screen.findByText('Sự kiện đã thay đổi trên Google.')).toBeTruthy(); expect(screen.getByRole('dialog', { name: 'Sửa sự kiện Google Calendar' })).toBeTruthy(); expect(refetchEvents).toHaveBeenCalledOnce();
  });

  it('creates in a selected writable calendar and confirms Google deletion', async () => {
    googleStatus = { configured: true, connected: true, canEdit: true, canManage: true, calendarId: 'primary', calendars: [{ id: 'primary', summary: 'Lịch chính', primary: true, canEdit: true }, { id: 'team', summary: 'Nhóm', canEdit: true }] }; addRecord.mockResolvedValue(true); vi.mocked(deleteGoogleCalendarEvent).mockResolvedValue({ configured: true, connected: true, deleted: true });
    const day = format(todayDate(), 'yyyy-MM-dd'); eventRows = [{ id: 'google', title: 'Họp nhóm', startDate: `${day}T10:00`, endDate: `${day}T11:00`, color: '#4285f4', googleEventId: 'g1', googleCalendarId: 'team', googleCalendarName: 'Nhóm', googleEtag: 'v1' }];
    render(<CalendarPage />); fireEvent.click(screen.getByRole('button', { name: 'Ngày' })); fireEvent.click(screen.getByRole('button', { name: 'Sự kiện' })); expect((screen.getByLabelText('Lưu vào') as HTMLSelectElement).value).toBe('primary'); fireEvent.change(screen.getByLabelText('Lưu vào'), { target: { value: 'team' } }); fireEvent.change(screen.getByLabelText('Tiêu đề sự kiện'), { target: { value: 'Mới' } }); fireEvent.click(screen.getByRole('button', { name: 'Lưu sự kiện' })); await waitFor(() => expect(addRecord).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mới', googleCalendarId: 'team' })));
    fireEvent.click(screen.getAllByText('Họp nhóm')[0]); fireEvent.click(screen.getByRole('button', { name: 'Xóa sự kiện' })); expect(deleteGoogleCalendarEvent).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xóa' })); await waitFor(() => expect(deleteGoogleCalendarEvent).toHaveBeenCalledWith({ eventId: 'g1', calendarId: 'team', etag: 'v1' }));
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
