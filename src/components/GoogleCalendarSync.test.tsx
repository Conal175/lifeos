import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleCalendarSync } from './GoogleCalendarSync';
import { completeGoogleCalendar, connectGoogleCalendar, disconnectGoogleCalendar, getGoogleCalendarStatus, syncGoogleCalendar } from '../lib/google-calendar';

vi.mock('../lib/google-calendar', () => ({ getGoogleCalendarStatus: vi.fn(), connectGoogleCalendar: vi.fn(), completeGoogleCalendar: vi.fn(), syncGoogleCalendar: vi.fn(), disconnectGoogleCalendar: vi.fn() }));

beforeEach(() => { vi.resetAllMocks(); window.localStorage.clear(); window.history.replaceState({}, '', '/calendar'); });
afterEach(cleanup);

describe('Google Calendar account connection', () => {
  it('shows a per-account connection button and explains explicit Google edits', async () => {
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: false });
    render(<GoogleCalendarSync userId="user-1" />);
    expect(await screen.findByRole('button', { name: 'Kết nối Google Calendar' })).toBeTruthy();
    expect(screen.getByText(/Mỗi tài khoản Life OS kết nối Google riêng/)).toBeTruthy(); expect(screen.getByText(/Tạo, sửa và xóa từ web được gửi trực tiếp lên Google/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Chính sách quyền riêng tư' }).getAttribute('href')).toBe('/privacy');
    expect(connectGoogleCalendar).not.toHaveBeenCalled();
  });

  it('keeps the connect action visible and actionable when OAuth is not configured', async () => {
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: false, connected: false }); vi.mocked(connectGoogleCalendar).mockRejectedValue(new Error('Quản trị viên chưa cấu hình Google OAuth.'));
    render(<GoogleCalendarSync userId="user-1" />); const button = await screen.findByRole('button', { name: 'Kết nối Google Calendar' }); await screen.findByText(/Quản trị viên cần cấu hình/);
    expect((button as HTMLButtonElement).disabled).toBe(false); fireEvent.click(button); expect(await screen.findByText('Quản trị viên chưa cấu hình Google OAuth.')).toBeTruthy(); expect(connectGoogleCalendar).toHaveBeenCalledOnce();
  });

  it('shows the connected Google account and syncs on demand', async () => {
    const onSynced = vi.fn(); vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true, googleEmail: 'lan@example.test', calendarName: 'Lịch Lan', lastSyncedAt: new Date().toISOString() }); vi.mocked(syncGoogleCalendar).mockResolvedValue({ configured: true, connected: true, googleEmail: 'lan@example.test', synced: 3, removed: 1 });
    render(<GoogleCalendarSync userId="user-1" onSynced={onSynced} />);
    expect(await screen.findByText('lan@example.test')).toBeTruthy(); expect(await screen.findByText(/Đã đồng bộ 3 sự kiện; gỡ 1 sự kiện cũ/)).toBeTruthy(); expect(syncGoogleCalendar).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ ngay' }));
    await waitFor(() => expect(syncGoogleCalendar).toHaveBeenCalledTimes(2)); expect(onSynced).toHaveBeenCalledTimes(2);
  });

  it('requires confirmation before disconnecting and removes only the current account connection', async () => {
    const onSynced = vi.fn(); vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true, googleEmail: 'lan@example.test', lastSyncedAt: new Date().toISOString() }); vi.mocked(syncGoogleCalendar).mockResolvedValue({ configured: true, connected: true, googleEmail: 'lan@example.test', synced: 0, removed: 0 }); vi.mocked(disconnectGoogleCalendar).mockResolvedValue({ configured: true, connected: false });
    render(<GoogleCalendarSync userId="user-1" onSynced={onSynced} />); await screen.findByText('lan@example.test'); await screen.findByText(/Đã đồng bộ 0 sự kiện/); onSynced.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Ngắt kết nối' })); expect(disconnectGoogleCalendar).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Xác nhận ngắt' }));
    await waitFor(() => expect(disconnectGoogleCalendar).toHaveBeenCalledOnce()); expect(await screen.findByText(/Đã ngắt kết nối và gỡ bản sao/)).toBeTruthy(); expect(onSynced).toHaveBeenCalledOnce();
  });

  it('completes an OAuth callback and clears it from the URL', async () => {
    window.history.replaceState({}, '', '/calendar?google_callback=1'); vi.mocked(completeGoogleCalendar).mockResolvedValue({ configured: true, connected: true, googleEmail: 'lan@example.test' }); vi.mocked(syncGoogleCalendar).mockResolvedValue({ configured: true, connected: true, googleEmail: 'lan@example.test', synced: 2, removed: 0 });
    render(<StrictMode><GoogleCalendarSync userId="user-1" /></StrictMode>); expect(await screen.findByText(/Đã đồng bộ 2 sự kiện/)).toBeTruthy(); expect(completeGoogleCalendar).toHaveBeenCalledOnce(); expect(getGoogleCalendarStatus).not.toHaveBeenCalled(); expect(window.location.search).toBe('');
  });

  it('offers reauthorization for old grants and reports capability to the Calendar', async () => {
    const onStatusChange = vi.fn(); vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true, canEdit: false, googleEmail: 'lan@example.test' }); vi.mocked(syncGoogleCalendar).mockResolvedValue({ configured: true, connected: true, canEdit: false, googleEmail: 'lan@example.test', synced: 0, removed: 0 }); vi.mocked(connectGoogleCalendar).mockRejectedValue(new Error('Không thể mở Google'));
    render(<GoogleCalendarSync userId="user-1" onStatusChange={onStatusChange} />); expect(await screen.findByText(/Kết nối hiện tại chỉ có quyền đọc/)).toBeTruthy(); expect(await screen.findByText(/Đã đồng bộ 0 sự kiện/)).toBeTruthy(); expect(onStatusChange).toHaveBeenLastCalledWith(expect.objectContaining({ canEdit: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Cấp quyền sửa' })); expect(await screen.findByText('Không thể mở Google')).toBeTruthy(); expect(connectGoogleCalendar).toHaveBeenCalledOnce();
  });

  it('shows partial database warnings once, avoids suggesting OAuth reconnect, and clears them after recovery', async () => {
    const warning = 'Holidays in Vietnam: Cơ sở dữ liệu chưa có cột ngày kết thúc sự kiện. Hãy áp dụng migration Google Calendar đợt 7 rồi thử lại.';
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true, canEdit: true, canManage: true, lastError: warning });
    vi.mocked(syncGoogleCalendar).mockResolvedValueOnce({ configured: true, connected: true, canEdit: true, canManage: true, synced: 0, removed: 0, calendarsSynced: 1, warnings: [warning], lastError: warning }).mockResolvedValueOnce({ configured: true, connected: true, canEdit: true, canManage: true, synced: 2, removed: 0, calendarsSynced: 3, lastError: null });
    render(<GoogleCalendarSync userId="user-1" />);
    expect(await screen.findByText(/Đã đồng bộ 0 sự kiện từ 1 lịch/)).toBeTruthy(); expect(screen.getAllByText(warning)).toHaveLength(1); expect(screen.queryByRole('button', { name: 'Kết nối lại Google' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ ngay' })); expect(await screen.findByText(/Đã đồng bộ 2 sự kiện từ 3 lịch/)).toBeTruthy(); expect(screen.queryByText(warning)).toBeNull();
  });

  it('allows retrying a failed status check and surfaces sync errors without hiding the account', async () => {
    vi.mocked(getGoogleCalendarStatus).mockRejectedValueOnce(new Error('Mạng tạm thời')).mockResolvedValue({ configured: true, connected: true, canEdit: true, googleEmail: 'lan@example.test' }); vi.mocked(syncGoogleCalendar).mockRejectedValue(new Error('Google yêu cầu kết nối lại'));
    render(<GoogleCalendarSync userId="user-1" />); expect(await screen.findByText('Mạng tạm thời')).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Google yêu cầu kết nối lại')).toBeTruthy(); expect(screen.getByText('lan@example.test')).toBeTruthy(); expect(screen.getByRole('button', { name: 'Cấp quyền quản lý lịch' })).toBeTruthy();
  });

  it('collapses and expands accessibly, remembers the preference per user and continues syncing', async () => {
    let finish!: (value: any) => void;
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true, canEdit: true, canManage: true, googleEmail: 'lan@example.test', calendars: [{ id: 'primary', summary: 'Lịch chính' }] });
    vi.mocked(syncGoogleCalendar).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const onSynced = vi.fn(); const view = render(<GoogleCalendarSync userId="user-1" onSynced={onSynced} />);
    await screen.findByText('lan@example.test'); await screen.findByRole('button', { name: 'Đang đồng bộ…' });
    const toggle = screen.getByRole('button', { name: 'Thu gọn' }); expect(toggle.getAttribute('aria-expanded')).toBe('true'); expect(toggle.getAttribute('aria-controls')).toBe('google-calendar-sync-content');
    fireEvent.click(toggle); expect(screen.getByRole('button', { name: 'Mở rộng' }).getAttribute('aria-expanded')).toBe('false'); expect(document.getElementById('google-calendar-sync-content')?.hidden).toBe(true); expect(screen.getByText('Đang đồng bộ…')).toBeTruthy();
    finish({ configured: true, connected: true, canEdit: true, canManage: true, googleEmail: 'lan@example.test', synced: 3, removed: 0, calendarsSynced: 1 }); await waitFor(() => expect(onSynced).toHaveBeenCalledOnce()); expect(screen.getByText(/Đã đồng bộ 3 sự kiện từ 1 lịch/)).toBeTruthy();
    view.unmount(); const again = render(<GoogleCalendarSync userId="user-1" />); expect(screen.getByRole('button', { name: 'Mở rộng' }).getAttribute('aria-expanded')).toBe('false'); again.unmount();
    render(<GoogleCalendarSync userId="user-2" />); expect(screen.getByRole('button', { name: 'Thu gọn' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('surfaces errors in the collapsed header and keeps the expanded action available', async () => {
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true, canEdit: true, canManage: true }); vi.mocked(syncGoogleCalendar).mockRejectedValue(new Error('Mạng tạm thời'));
    render(<GoogleCalendarSync userId="user-1" />); expect(await screen.findByText('Mạng tạm thời')).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Thu gọn' })); expect(screen.getByText('Không thể đồng bộ. Mở rộng để xem chi tiết.')).toBeTruthy(); expect(screen.queryByText('Mạng tạm thời')).toBeNull(); fireEvent.click(screen.getByRole('button', { name: 'Mở rộng' })); expect(screen.getByText('Mạng tạm thời')).toBeTruthy();
  });
});
