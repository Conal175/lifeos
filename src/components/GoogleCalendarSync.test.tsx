import { StrictMode } from 'react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completeGoogleCalendar, connectGoogleCalendar, disconnectGoogleCalendar, getGoogleCalendarStatus, syncGoogleCalendar } from '../lib/google-calendar';

const googleCalendarMocks = vi.hoisted(() => ({ getGoogleCalendarStatus: vi.fn(), connectGoogleCalendar: vi.fn(), completeGoogleCalendar: vi.fn(), syncGoogleCalendar: vi.fn(), disconnectGoogleCalendar: vi.fn() }));
vi.mock('../lib/google-calendar', () => googleCalendarMocks);
let GoogleCalendarSync: typeof import('./GoogleCalendarSync').GoogleCalendarSync;

beforeEach(async () => {
  vi.resetModules(); vi.resetAllMocks(); window.localStorage.clear(); window.history.replaceState({}, '', '/calendar');
  ({ GoogleCalendarSync } = await import('./GoogleCalendarSync'));
});
afterEach(cleanup);

describe('Google Calendar account connection', () => {
  it('shows a per-account connection button and explains explicit Google edits', async () => {
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: false });
    render(<GoogleCalendarSync userId="user-1" />);
    expect(await screen.findByRole('button', { name: 'Kết nối Google Calendar' })).toBeTruthy();
    expect(screen.getByText(/Mỗi tài khoản Life OS kết nối Google riêng/)).toBeTruthy(); expect(screen.getByText(/Tạo, sửa và xóa từ web được gửi trực tiếp lên Google/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Chính sách quyền riêng tư' }).getAttribute('href')).toBe('/privacy');
    expect(connectGoogleCalendar).not.toHaveBeenCalled(); expect(syncGoogleCalendar).not.toHaveBeenCalled();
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

  it('syncs only on the initial open or manual action, not on focus, visibility or a timer', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true, canEdit: true, canManage: true }); vi.mocked(syncGoogleCalendar).mockResolvedValue({ configured: true, connected: true, synced: 2, removed: 0 });
      render(<GoogleCalendarSync userId="user-1" />); await act(async () => {});
      expect(syncGoogleCalendar).toHaveBeenCalledOnce(); expect(screen.getByRole('button', { name: 'Đồng bộ ngay' })).toBeTruthy();
      act(() => { fireEvent.focus(window); fireEvent(document, new Event('visibilitychange')); vi.advanceTimersByTime(180_000); });
      expect(syncGoogleCalendar).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ ngay' })); await act(async () => {}); expect(syncGoogleCalendar).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it('does not sync again when navigating away and back in the same document, but syncs for another account', async () => {
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true, canEdit: true, canManage: true, googleEmail: 'lan@example.test' }); vi.mocked(syncGoogleCalendar).mockResolvedValue({ configured: true, connected: true, canEdit: true, canManage: true, googleEmail: 'lan@example.test', synced: 2, removed: 0 });
    const view = render(<MemoryRouter initialEntries={['/calendar']}><Link to="/other">Trang khác</Link><Link to="/calendar">Lịch</Link><Routes><Route path="/calendar" element={<GoogleCalendarSync userId="user-1" />} /><Route path="/other" element={<h1>Trang khác</h1>} /></Routes></MemoryRouter>);
    await screen.findByText(/Đã đồng bộ 2 sự kiện/); expect(syncGoogleCalendar).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('link', { name: 'Trang khác' })); expect(screen.getByRole('heading', { name: 'Trang khác' })).toBeTruthy(); expect(syncGoogleCalendar).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('link', { name: 'Lịch' })); await screen.findByText('lan@example.test'); expect(getGoogleCalendarStatus).toHaveBeenCalledTimes(2); expect(syncGoogleCalendar).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ ngay' })); await waitFor(() => expect(syncGoogleCalendar).toHaveBeenCalledTimes(2)); view.unmount();
    render(<GoogleCalendarSync userId="user-2" />); await screen.findByText(/Đã đồng bộ 2 sự kiện/); expect(syncGoogleCalendar).toHaveBeenCalledTimes(3);
  });

  it('syncs again when a new browser document opens for the same account', async () => {
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true }); vi.mocked(syncGoogleCalendar).mockResolvedValue({ configured: true, connected: true, synced: 2, removed: 0 });
    const first = render(<GoogleCalendarSync userId="user-1" />); await screen.findByText(/Đã đồng bộ 2 sự kiện/); expect(syncGoogleCalendar).toHaveBeenCalledOnce(); first.unmount();
    vi.resetModules(); const { GoogleCalendarSync: FreshDocument } = await import('./GoogleCalendarSync');
    render(<FreshDocument userId="user-1" />); await screen.findByText(/Đã đồng bộ 2 sự kiện/); expect(getGoogleCalendarStatus).toHaveBeenCalledTimes(2); expect(syncGoogleCalendar).toHaveBeenCalledTimes(2);
  });

  it('syncs only once in StrictMode and does not retry a failed automatic sync on route remount', async () => {
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true, canEdit: true, canManage: true }); vi.mocked(syncGoogleCalendar).mockRejectedValueOnce(new Error('Mạng tạm thời')).mockResolvedValue({ configured: true, connected: true, canEdit: true, canManage: true, synced: 2, removed: 0 });
    const first = render(<StrictMode><GoogleCalendarSync userId="user-1" /></StrictMode>); await screen.findByText('Mạng tạm thời'); expect(getGoogleCalendarStatus).toHaveBeenCalledOnce(); expect(syncGoogleCalendar).toHaveBeenCalledOnce(); first.unmount();
    render(<StrictMode><GoogleCalendarSync userId="user-1" /></StrictMode>); await screen.findByRole('button', { name: 'Đồng bộ ngay' }); expect(getGoogleCalendarStatus).toHaveBeenCalledTimes(2); expect(syncGoogleCalendar).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ ngay' })); await screen.findByText(/Đã đồng bộ 2 sự kiện/); expect(syncGoogleCalendar).toHaveBeenCalledTimes(2);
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

  it('does not sync or stay busy when an OAuth callback reports no connection', async () => {
    window.history.replaceState({}, '', '/calendar?google_callback=1'); vi.mocked(completeGoogleCalendar).mockResolvedValue({ configured: true, connected: false });
    render(<GoogleCalendarSync userId="user-1" />); const button = await screen.findByRole('button', { name: 'Kết nối Google Calendar' }); expect((button as HTMLButtonElement).disabled).toBe(false); expect(syncGoogleCalendar).not.toHaveBeenCalled(); expect(window.location.search).toBe('');
  });

  it('syncs after an explicit OAuth callback even if Calendar was already opened', async () => {
    vi.mocked(getGoogleCalendarStatus).mockResolvedValue({ configured: true, connected: true }); vi.mocked(completeGoogleCalendar).mockResolvedValue({ configured: true, connected: true }); vi.mocked(syncGoogleCalendar).mockResolvedValue({ configured: true, connected: true, synced: 2, removed: 0 });
    const first = render(<GoogleCalendarSync userId="user-1" />); await screen.findByText(/Đã đồng bộ 2 sự kiện/); first.unmount();
    window.history.replaceState({}, '', '/calendar?google_callback=1'); render(<GoogleCalendarSync userId="user-1" />); await screen.findByText(/Đã đồng bộ 2 sự kiện/); expect(completeGoogleCalendar).toHaveBeenCalledOnce(); expect(syncGoogleCalendar).toHaveBeenCalledTimes(2); expect(window.location.search).toBe('');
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
