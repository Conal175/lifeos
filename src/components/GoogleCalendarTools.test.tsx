import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoogleCalendarTools } from './GoogleCalendarTools';
import { manageGoogleCalendar, searchGoogleCalendarEvents, syncGoogleCalendar } from '../lib/google-calendar';

vi.mock('../lib/google-calendar', () => ({ manageGoogleCalendar: vi.fn(), searchGoogleCalendarEvents: vi.fn(), syncGoogleCalendar: vi.fn(), exportLocalGoogleCalendarEvents: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const status = { configured: true, connected: true, canEdit: true, canManage: true, calendars: [{ id: 'primary', summary: 'Lịch chính', primary: true, canEdit: true, canManage: true }, { id: 'team', summary: 'Nhóm', canEdit: true, canManage: true }] };

describe('Google Calendar tools', () => {
  it('filters calendars, manages secondary calendars and searches Google', async () => {
    const hidden = vi.fn(); const search = vi.fn(); const onStatus = vi.fn(); const refresh = vi.fn(); const open = vi.fn(); vi.mocked(manageGoogleCalendar).mockResolvedValue({ ...status, saved: true, calendarId: 'team' }); vi.mocked(searchGoogleCalendarEvents).mockResolvedValue({ ...status, events: [{ id: 'remote', title: 'Tìm thấy', date: '2026-12-21', google_calendar_id: 'team' }] });
    render(<GoogleCalendarTools status={status} hidden={[]} onHidden={hidden} search="Tìm" onSearch={search} onStatus={onStatus} onRefresh={refresh} onOpen={open} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Nhóm' })); expect(hidden).toHaveBeenCalledWith(['team']);
    fireEvent.click(screen.getByRole('button', { name: 'Đổi tên Nhóm' })); fireEvent.change(screen.getByLabelText('Tên lịch mới để đổi'), { target: { value: 'Đổi' } }); fireEvent.click(screen.getByRole('button', { name: 'Lưu tên' })); await waitFor(() => expect(manageGoogleCalendar).toHaveBeenCalledWith({ operation: 'update', calendarId: 'team', summary: 'Đổi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tìm trên Google' })); await screen.findByText('Tìm thấy'); fireEvent.click(screen.getByRole('button', { name: 'Mở trong Life OS' })); expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'remote' }));
  });

  it('explains duplicate holiday feeds without hiding either calendar automatically', () => {
    const calendars = [{ id: 'en.vietnamese#holiday@group.v.calendar.google.com', summary: 'Holidays in Vietnam' }, { id: 'vi.vietnamese#holiday@group.v.calendar.google.com', summary: 'Ngày lễ ở Việt Nam' }];
    const view = render(<GoogleCalendarTools status={{ ...status, calendars }} hidden={[]} onHidden={vi.fn()} search="" onSearch={vi.fn()} onStatus={vi.fn()} onRefresh={vi.fn()} />);
    expect(screen.getByText(/Bạn đang bật nhiều lịch ngày lễ/)).toBeTruthy(); expect((screen.getByRole('checkbox', { name: 'Holidays in Vietnam' }) as HTMLInputElement).checked).toBe(true); expect((screen.getByRole('checkbox', { name: 'Ngày lễ ở Việt Nam' }) as HTMLInputElement).checked).toBe(true);
    view.rerender(<GoogleCalendarTools status={{ ...status, calendars }} hidden={[calendars[0].id]} onHidden={vi.fn()} search="" onSearch={vi.fn()} onStatus={vi.fn()} onRefresh={vi.fn()} />); expect(screen.queryByText(/Bạn đang bật nhiều lịch ngày lễ/)).toBeNull();
  });

  it('requests full history without changing local filters', async () => {
    vi.mocked(syncGoogleCalendar).mockResolvedValue({ ...status, synced: 4, removed: 0, calendarsSynced: 2 }); const refresh = vi.fn(); render(<GoogleCalendarTools status={status} hidden={[]} onHidden={vi.fn()} search="" onSearch={vi.fn()} onStatus={vi.fn()} onRefresh={refresh} />); fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ toàn bộ lịch sử' })); await waitFor(() => expect(syncGoogleCalendar).toHaveBeenCalledWith({ full: true })); expect(refresh).toHaveBeenCalledOnce();
  });
});
