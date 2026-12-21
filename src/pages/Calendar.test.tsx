import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarPage } from './Calendar';

const addRecord = vi.fn();
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: () => ({ data: [], isLoading: false, addRecord, updateRecord: vi.fn(), deleteRecord: vi.fn(), error: null, mutationError: null, isSaving: false, refetch: vi.fn() }) }));

afterEach(() => { cleanup(); addRecord.mockReset(); });

describe('Calendar form', () => {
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
