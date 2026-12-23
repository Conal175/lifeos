import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Budgets } from './Budgets';

const budget = { id: 'budget', name: 'Ăn uống', category: 'Ăn uống', limit: 1000, spent: 0, period: 'month', startDate: '2026-12-01' };
const debt = { id: 'debt', person: 'An', type: 'owe', amount: 500, paidAmount: 100, completed: false, dueDate: '2026-12-31' };
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'budgets' ? [budget] : table === 'debts' ? [debt] : [], isLoading: false, addRecord: vi.fn(), updateRecord: vi.fn(), deleteRecord: vi.fn(), error: null, mutationError: null, isSaving: false, refetch: vi.fn() }) }));
afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); });

describe('budget and debt actions', () => {
  it('opens the debt tab from an AI result link', () => {
    window.history.replaceState({}, '', '/budgets?tab=debts'); render(<Budgets />);
    expect(screen.getByText(/Còn: 400 ₫/)).toBeTruthy();
  });

  it('shows remaining budget and debt amounts and keeps payment accessible', () => {
    render(<Budgets />);
    expect(screen.getByText('Còn lại: 1.000 ₫')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Quản lý Nợ/ }));
    expect(screen.getByText(/Còn: 400 ₫/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Thanh toán' })).toBeTruthy();
  });
});
