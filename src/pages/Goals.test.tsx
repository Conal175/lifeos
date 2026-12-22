import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Goals } from './Goals';

const refetchHistory = vi.fn();
let historyError: Error | null = null;
const goal = { id: 'goal', userId: 'user-1', name: 'Du lịch', icon: '💰', target: 1000, current: 300, deadline: '2026-12-31', color: '#6366f1' };
const movements = [
  { id: 'old', goalId: 'goal', direction: 'deposit', amount: 400, date: '2026-12-19', createdAt: '2026-12-19T00:00:00Z' },
  { id: 'new', goalId: 'goal', direction: 'withdraw', amount: 100, date: '2026-12-20', createdAt: '2026-12-20T00:00:00Z' },
  { id: 'other', goalId: 'other-goal', direction: 'deposit', amount: 999, date: '2026-12-21', createdAt: '2026-12-21T00:00:00Z' },
];

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'savings_goals' ? [goal] : movements, isLoading: false, addRecord: vi.fn(), updateRecord: vi.fn(), deleteRecord: vi.fn(), error: table === 'savings_movements' ? historyError : null, mutationError: null, isSaving: false, refetch: refetchHistory }) }));

afterEach(() => { cleanup(); historyError = null; refetchHistory.mockReset(); });

describe('Savings history', () => {
  it('shows the remaining amount and can fill it before confirming a deposit', () => {
    render(<Goals />);
    expect(screen.getByText('Còn 700 ₫')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nạp tiền' }));
    fireEvent.click(screen.getByRole('button', { name: 'Nạp phần còn lại (700 ₫)' }));
    expect((screen.getByLabelText('Số tiền nạp hoặc rút') as HTMLInputElement).value).toBe('700');
  });

  it('shows only this fund’s deposits and withdrawals, newest first', () => {
    render(<Goals />);
    fireEvent.click(screen.getByRole('button', { name: 'Lịch sử nạp/rút' }));
    const dialog = screen.getByRole('dialog');
    const rows = within(dialog).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Rút tiền');
    expect(rows[0].textContent).toContain('20/12/2026');
    expect(rows[1].textContent).toContain('Nạp tiền');
    expect(dialog.textContent).not.toContain('999');
  });
  it('shows a retry rather than an empty history when loading fails', () => {
    historyError = new Error('Failed to fetch');
    render(<Goals />);
    fireEvent.click(screen.getByRole('button', { name: 'Lịch sử nạp/rút' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('alert').textContent).toContain('Không thể kết nối');
    expect(within(dialog).queryByText(/Chưa có giao dịch/)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thử lại' }));
    expect(refetchHistory).toHaveBeenCalledOnce();
  });
});
