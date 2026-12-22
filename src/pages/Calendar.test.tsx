import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarPage } from './Calendar';
import { format } from 'date-fns';
import { todayDate } from '../utils/date';

const addRecord = vi.fn();
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: () => ({ data: [], isLoading: false, addRecord, updateRecord: vi.fn(), deleteRecord: vi.fn(), error: null, mutationError: null, isSaving: false, refetch: vi.fn() }) }));

afterEach(() => { cleanup(); addRecord.mockReset(); delete (window as any).matchMedia; });

describe('Calendar form', () => {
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
