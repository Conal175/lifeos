import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoogleCalendarTools } from './GoogleCalendarTools';
import { manageGoogleCalendar, searchGoogleCalendarEvents, syncGoogleCalendar } from '../lib/google-calendar';

vi.mock('../lib/google-calendar', () => ({ manageGoogleCalendar: vi.fn(), searchGoogleCalendarEvents: vi.fn(), syncGoogleCalendar: vi.fn(), exportLocalGoogleCalendarEvents: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); window.localStorage.clear(); });
const status = { configured: true, connected: true, canEdit: true, canManage: true, calendars: [{ id: 'primary', summary: 'Lịch chính', primary: true, canEdit: true, canManage: true }, { id: 'team', summary: 'Nhóm', canEdit: true, canManage: true }] };

describe('Google Calendar tools', () => {
  it('filters calendars, manages secondary calendars and searches Google', async () => {
    const hidden = vi.fn(); const search = vi.fn(); const onStatus = vi.fn(); const refresh = vi.fn(); const open = vi.fn(); vi.mocked(manageGoogleCalendar).mockResolvedValue({ ...status, saved: true, calendarId: 'team' }); vi.mocked(searchGoogleCalendarEvents).mockResolvedValue({ ...status, events: [{ id: 'remote', title: 'Tìm thấy', date: '2026-12-21', google_calendar_id: 'team' }] });
    render(<GoogleCalendarTools status={status} hidden={[]} onHidden={hidden} search="Tìm" onSearch={search} onStatus={onStatus} onRefresh={refresh} onOpen={open} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Nhóm' })); expect(hidden).toHaveBeenCalledWith(['team']);
    fireEvent.click(screen.getByRole('button', { name: 'Đổi tên Nhóm' })); fireEvent.change(screen.getByLabelText('Tên lịch mới để đổi'), { target: { value: 'Đổi' } }); fireEvent.click(screen.getByRole('button', { name: 'Lưu tên' })); await waitFor(() => expect(manageGoogleCalendar).toHaveBeenCalledWith({ operation: 'update', calendarId: 'team', summary: 'Đổi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tìm trên Google' })); await screen.findByText('Tìm thấy'); fireEvent.click(screen.getByRole('button', { name: 'Mở trong Life OS' })); expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'remote' }));
  });

  it('collapses calendar tools, keeps quick search available and remembers the preference per user', () => {
    const onSearch = vi.fn(); const props = { status, hidden: [], onHidden: vi.fn(), search: 'Họp', onSearch, onStatus: vi.fn(), onRefresh: vi.fn() };
    const view = render(<GoogleCalendarTools userId="user-1" {...props} />);
    const toggle = screen.getByRole('button', { name: 'Thu gọn lịch và tìm kiếm' }); expect(toggle.getAttribute('aria-expanded')).toBe('true'); expect(toggle.getAttribute('aria-controls')).toBe('google-calendar-tools-content');
    fireEvent.click(toggle); expect(screen.getByRole('button', { name: 'Mở rộng lịch và tìm kiếm' }).getAttribute('aria-expanded')).toBe('false'); expect(document.getElementById('google-calendar-tools-content')?.hidden).toBe(true); expect(screen.queryByRole('checkbox', { name: 'Nhóm' })).toBeNull(); expect(screen.getByRole('textbox', { name: 'Tìm sự kiện' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm sự kiện' }), { target: { value: 'Mới' } }); expect(onSearch).toHaveBeenCalledWith('Mới'); view.unmount();
    const again = render(<GoogleCalendarTools userId="user-1" {...props} />); expect(screen.getByRole('button', { name: 'Mở rộng lịch và tìm kiếm' })).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Mở rộng lịch và tìm kiếm' })); expect(screen.getByRole('checkbox', { name: 'Nhóm' })).toBeTruthy(); again.unmount();
    render(<GoogleCalendarTools userId="user-2" {...props} />); expect(screen.getByRole('button', { name: 'Thu gọn lịch và tìm kiếm' })).toBeTruthy();
  });

  it('defaults to collapsed on small screens and still respects an explicit preference', () => {
    const original = window.matchMedia; window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    try { const props = { status, hidden: [], onHidden: vi.fn(), search: '', onSearch: vi.fn(), onStatus: vi.fn(), onRefresh: vi.fn() }; const view = render(<GoogleCalendarTools userId="mobile" {...props} />); expect(screen.getByRole('button', { name: 'Mở rộng lịch và tìm kiếm' })).toBeTruthy(); expect(screen.getByRole('textbox', { name: 'Tìm sự kiện' })).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Mở rộng lịch và tìm kiếm' })); view.unmount(); render(<GoogleCalendarTools userId="mobile" {...props} />); expect(screen.getByRole('button', { name: 'Thu gọn lịch và tìm kiếm' })).toBeTruthy(); } finally { window.matchMedia = original; }
  });

  it('hides rename and delete actions for read-only holiday calendars', () => {
    const calendars = [{ id: 'en.vietnamese#holiday@group.v.calendar.google.com', summary: 'Holidays in Vietnam', canEdit: false, accessRole: 'reader' }]; render(<GoogleCalendarTools status={{ ...status, calendars }} hidden={[]} onHidden={vi.fn()} search="" onSearch={vi.fn()} onStatus={vi.fn()} onRefresh={vi.fn()} />); expect(screen.queryByRole('button', { name: 'Đổi tên Holidays in Vietnam' })).toBeNull(); expect(screen.queryByRole('button', { name: 'Xóa lịch Holidays in Vietnam' })).toBeNull(); expect(screen.getByRole('checkbox', { name: 'Holidays in Vietnam · chỉ xem' })).toBeTruthy(); expect(screen.getByRole('button', { name: 'Hiển thị Google: Holidays in Vietnam' })).toBeTruthy();
  });

  it('explains duplicate holiday feeds without hiding either calendar automatically', () => {
    const calendars = [{ id: 'en.vietnamese#holiday@group.v.calendar.google.com', summary: 'Holidays in Vietnam' }, { id: 'vi.vietnamese#holiday@group.v.calendar.google.com', summary: 'Ngày lễ ở Việt Nam' }];
    const view = render(<GoogleCalendarTools status={{ ...status, calendars }} hidden={[]} onHidden={vi.fn()} search="" onSearch={vi.fn()} onStatus={vi.fn()} onRefresh={vi.fn()} />);
    expect(screen.getByText(/Bạn đang bật nhiều lịch ngày lễ/)).toBeTruthy(); expect((screen.getByRole('checkbox', { name: 'Holidays in Vietnam' }) as HTMLInputElement).checked).toBe(true); expect((screen.getByRole('checkbox', { name: 'Ngày lễ ở Việt Nam' }) as HTMLInputElement).checked).toBe(true);
    view.rerender(<GoogleCalendarTools status={{ ...status, calendars }} hidden={[calendars[0].id]} onHidden={vi.fn()} search="" onSearch={vi.fn()} onStatus={vi.fn()} onRefresh={vi.fn()} />); expect(screen.queryByText(/Bạn đang bật nhiều lịch ngày lễ/)).toBeNull();
  });

  it('opens remote search results from a collapsed panel and links event locations to Maps', async () => {
    vi.mocked(searchGoogleCalendarEvents).mockResolvedValue({ ...status, events: [{ id: 'remote', title: 'Họp', date: '2026-12-21', google_calendar_id: 'team', google_event_id: 'remote', location: 'Hà Nội' }] });
    window.localStorage.setItem('lifeos:google-calendar-tools:collapsed:user-1', 'true'); render(<GoogleCalendarTools userId="user-1" status={status} hidden={[]} onHidden={vi.fn()} search="Họp" onSearch={vi.fn()} onStatus={vi.fn()} onRefresh={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tìm trên Google' })); await screen.findByText('Họp'); expect(document.getElementById('google-calendar-tools-content')?.hidden).toBe(false); expect(screen.getByRole('link', { name: 'Mở Google Maps: Hà Nội' }).getAttribute('href')).toContain('query=H%C3%A0%20N%E1%BB%99i');
  });

  it('requests full history without changing local filters', async () => {
    vi.mocked(syncGoogleCalendar).mockResolvedValue({ ...status, synced: 4, removed: 0, calendarsSynced: 2 }); const refresh = vi.fn(); render(<GoogleCalendarTools status={status} hidden={[]} onHidden={vi.fn()} search="" onSearch={vi.fn()} onStatus={vi.fn()} onRefresh={refresh} />); fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ toàn bộ lịch sử' })); await waitFor(() => expect(syncGoogleCalendar).toHaveBeenCalledWith({ full: true })); expect(refresh).toHaveBeenCalledOnce();
  });
});
