import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Budgets } from './Budgets';

const harness = vi.hoisted(() => {
  const makeDebts = () => [{ id: 'debt', person: 'An', type: 'owe' as const, amount: 500, paidAmount: 100, completed: false, dueDate: '2026-12-31' }];
  return {
    budget: { id: 'budget', name: 'Ăn uống', category: 'Ăn uống', limit: 1000, spent: 0, period: 'month' as const, startDate: '2026-12-01' },
    debts: makeDebts(),
    listeners: new Set<() => void>(),
    setQueriesData: vi.fn(),
    invalidateQueries: vi.fn(),
    recordPayment: vi.fn(),
    undoPayment: vi.fn(),
    refetch: vi.fn(),
    notify() { this.listeners.forEach(listener => listener()); },
    reset() {
      this.debts = makeDebts();
      this.listeners.clear();
      this.setQueriesData.mockReset().mockImplementation((_filter: unknown, updater: (current: unknown) => unknown) => {
        this.debts = updater(this.debts) as ReturnType<typeof makeDebts>;
        this.notify();
      });
      this.invalidateQueries.mockReset().mockResolvedValue(undefined);
      this.recordPayment.mockReset().mockResolvedValue('debt');
      this.undoPayment.mockReset().mockResolvedValue(undefined);
      this.refetch.mockReset().mockResolvedValue({});
    },
  };
});

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: harness.invalidateQueries, setQueriesData: harness.setQueriesData }),
}));
vi.mock('../hooks/useData', async () => {
  const { useEffect, useState } = await import('react');
  return {
    useTableData: (table: string) => {
      const [, setTick] = useState(0);
      useEffect(() => {
        const listener = () => setTick(value => value + 1);
        harness.listeners.add(listener);
        return () => { harness.listeners.delete(listener); };
      }, []);
      return {
        data: table === 'budgets' ? [harness.budget] : table === 'debts' ? harness.debts : [],
        isLoading: false,
        addRecord: vi.fn(),
        updateRecord: vi.fn(),
        deleteRecord: vi.fn(),
        error: null,
        mutationError: null,
        isSaving: false,
        refetch: harness.refetch,
      };
    },
  };
});
vi.mock('../lib/supabase', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/supabase')>();
  return { ...actual, recordDebtPayment: harness.recordPayment, undoDebtPayment: harness.undoPayment };
});

beforeEach(() => harness.reset());
afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); });

describe('budget and debt actions', () => {
  it('opens the debt tab from an AI result link', () => {
    window.history.replaceState({}, '', '/budgets?tab=debts'); render(<Budgets />);
    expect(screen.getByText('Còn lại 400 ₫')).toBeTruthy();
    expect(screen.getByText('Tổng: 500 ₫ • Đã thanh toán: 100 ₫')).toBeTruthy();
  });

  it('shows remaining budget and debt amounts and keeps payment accessible', () => {
    render(<Budgets />);
    expect(screen.getByText('Còn lại: 1.000 ₫')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Quản lý Nợ/ }));
    expect(screen.getByText('Còn lại 400 ₫')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Thanh toán' })).toBeTruthy();
  });

  it('totals the remaining debt above the list with a direction breakdown', () => {
    window.history.replaceState({}, '', '/budgets?tab=debts'); render(<Budgets />);
    expect(screen.getByText('Tổng tiền còn lại')).toBeTruthy();
    expect(screen.getByText('400 ₫')).toBeTruthy();
    expect(screen.getByText('Tôi đang nợ: 400 ₫ • Người khác nợ tôi: 0 ₫')).toBeTruthy();
  });

  it('changes the debt balance immediately after a payment is recorded', async () => {
    window.history.replaceState({}, '', '/budgets?tab=debts'); render(<Budgets />);
    expect(screen.getByText('Còn lại 400 ₫')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thanh toán' }));
    expect((screen.getByDisplayValue('400') as HTMLInputElement).value).toBe('400');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' })); });
    expect(harness.recordPayment).toHaveBeenCalledWith('debt', 400, true, expect.any(String), expect.any(String));
    expect(harness.setQueriesData).toHaveBeenCalledTimes(1);
    expect(harness.setQueriesData).toHaveBeenCalledWith({ queryKey: ['debts', 'user'] }, expect.any(Function));
    expect(harness.debts[0]).toMatchObject({ paidAmount: 500, completed: true });
    expect(screen.getByText('Đã tất toán 0 ₫')).toBeTruthy();
    expect(screen.getByText('Tổng: 500 ₫ • Đã thanh toán: 500 ₫')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Xác nhận' })).toBeNull();
    expect(harness.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['transactions', 'user'] });
    expect(harness.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['debt_payments', 'user'] });
  });

  it('keeps the previous balance and shows the server error when a payment is rejected', async () => {
    harness.recordPayment.mockRejectedValueOnce(new Error('Số tiền không được vượt quá phần nợ còn lại.'));
    window.history.replaceState({}, '', '/budgets?tab=debts'); render(<Budgets />);
    fireEvent.click(screen.getByRole('button', { name: 'Thanh toán' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' })); });
    expect(screen.getAllByText('Số tiền không được vượt quá phần nợ còn lại.').length).toBeGreaterThan(0);
    expect(harness.setQueriesData).not.toHaveBeenCalled();
    expect(screen.getByText('Còn lại 400 ₫')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xác nhận' })).toBeTruthy();
  });

  it('clears a stale payment error when the edit modal opens', async () => {
    harness.recordPayment.mockRejectedValueOnce(new Error('Số tiền không được vượt quá phần nợ còn lại.'));
    window.history.replaceState({}, '', '/budgets?tab=debts'); render(<Budgets />);
    fireEvent.click(screen.getByRole('button', { name: 'Thanh toán' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' })); });
    expect(screen.getAllByText('Số tiền không được vượt quá phần nợ còn lại.').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sửa khoản nợ: An' }));
    expect(screen.getByRole('heading', { name: 'Sửa khoản nợ' })).toBeTruthy();
    expect(screen.queryByText('Số tiền không được vượt quá phần nợ còn lại.')).toBeNull();
  });

  it('reloads the debt balance from the server after undoing the last payment', async () => {
    window.history.replaceState({}, '', '/budgets?tab=debts'); render(<Budgets />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác lần cuối' })); });
    expect(harness.undoPayment).toHaveBeenCalledWith('debt');
    expect(harness.refetch).toHaveBeenCalledTimes(1);
    expect(harness.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['transactions', 'user'] });
    expect(screen.getByRole('button', { name: 'Hoàn tác lần cuối' })).toBeTruthy();
  });
});
