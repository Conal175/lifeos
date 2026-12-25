import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Reports } from './Reports';

const harness = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  refetch: vi.fn(),
  reset(tables: Record<string, unknown[]>) {
    this.tables = tables;
    this.refetch.mockReset().mockResolvedValue({});
  },
}));

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' }, theme: 'light' }) }));
vi.mock('../hooks/useData', () => ({
  useTableData: (table: string) => ({
    data: harness.tables[table] ?? [],
    isLoading: false,
    error: undefined,
    refetch: harness.refetch,
    mutationError: undefined,
    isSaving: false,
    addRecord: vi.fn(),
    updateRecord: vi.fn(),
    deleteRecord: vi.fn(),
  }),
}));

import type { Habit, Journal, Transaction } from '../types';

// December 2026: 2026-12-01 (Mon) … 2026-12-31; previous month November.
function tx(partial: Partial<Transaction>): Transaction {
  return { id: 'x', userId: 'user-1', type: 'expense', amount: 0, category: 'Khác', description: '', tags: [], date: '2026-12-05', ...partial };
}

beforeEach(() => {
  harness.reset({
    transactions: [
      tx({ id: 'i1', type: 'income', amount: 10_000_000, category: 'Lương', date: '2026-12-01' }),
      tx({ id: 'e1', type: 'expense', amount: 2_000_000, category: 'Ăn uống', date: '2026-12-03' }),
      tx({ id: 'e2', type: 'expense', amount: 1_000_000, category: 'Di chuyển', date: '2026-12-10' }),
      tx({ id: 'd1', type: 'transfer', amount: 500_000, transferDirection: 'debt_collection', date: '2026-12-12' }),
      tx({ id: 'd2', type: 'transfer', amount: 300_000, transferDirection: 'debt_payment', date: '2026-12-15' }),
      tx({ id: 'p1', type: 'expense', amount: 4_000_000, category: 'Ăn uống', date: '2026-11-08' }),
      tx({ id: 'out', type: 'expense', amount: 9_999_999, category: 'Ngoài kỳ', date: '2026-10-01' }),
    ],
    journal: [
      { id: 'j1', userId: 'user-1', date: '2026-12-02', content: 'vui', mood: 5, attachments: [], locked: false },
      { id: 'j2', userId: 'user-1', date: '2026-12-20', content: 'ok', mood: 3, attachments: [], locked: false },
    ] as Journal[],
    habits: [
      { id: 'h1', userId: 'user-1', name: 'Đọc sách', icon: '', color: '', streak: 3, frequency: 'daily', completedDates: ['2026-12-01', '2026-12-02', '2026-12-03'] },
    ] as Habit[],
  });
});
afterEach(cleanup);

function renderReports(initial = '/reports') {
  return render(<MemoryRouter initialEntries={[initial]}><Routes><Route path="/reports" element={<Reports />} /></Routes></MemoryRouter>);
}


describe('Reports', () => {
  it('summarizes the month with the global flow semantics', () => {
    renderReports();
    expect(screen.getByRole('heading', { name: /Báo cáo/ })).toBeTruthy();
    expect(screen.getByText('10.500.000 ₫')).toBeTruthy(); // income 10tr + debt_collection 0.5tr
    expect(screen.getByText('3.300.000 ₫')).toBeTruthy(); // expenses 3tr + debt_payment 0.3tr
    expect(screen.getByText('So với kỳ trước -17%')).toBeTruthy(); // 3.3tr vs 4tr (November); Math.round(-17.5) = -17
    expect(screen.queryByText('9.999.999 ₫')).toBeNull(); // outside-period transaction stays out
  });

  it('renders the charts with data instead of empty hints', () => {
    renderReports();
    expect(screen.queryByText('Chưa có giao dịch trong kỳ đã chọn.')).toBeNull();
    expect(screen.getAllByText('Ăn uống').length).toBeGreaterThan(0); // pie legend + top-expense list
    expect(screen.getByText('Đọc sách')).toBeTruthy();
    expect(screen.getByText('Chi tiêu lớn nhất trong kỳ')).toBeTruthy();
    expect(screen.getByText('2.000.000 ₫')).toBeTruthy(); // top expense
  });

  it('switches periods through the URL query param', () => {
    const { container } = renderReports('/reports?period=last_month');
    expect(screen.getAllByText('4.000.000 ₫').length).toBeGreaterThan(0); // total and top expense both show it
    expect(container.textContent).toContain('Tháng trước');
  });

  it('shows empty hints for a period without data', () => {
    harness.reset({ transactions: [], journal: [], habits: [] });
    renderReports('/reports?period=90d');
    expect(screen.getByText('Chưa có giao dịch trong kỳ đã chọn.')).toBeTruthy();
    expect(screen.getByText('Chưa có bài nhật ký nào được chấm tâm trạng trong kỳ.')).toBeTruthy();
    expect(screen.getByText('Chưa có thói quen nào được theo dõi trong kỳ.')).toBeTruthy();
    expect(screen.queryByText('Chi tiêu lớn nhất trong kỳ')).toBeNull();
  });

  it('marks the active period button with aria-pressed', () => {
    renderReports('/reports?period=90d');
    const active = screen.getByRole('button', { name: '90 ngày qua' });
    expect(active.getAttribute('aria-pressed')).toBe('true');
    const inactive = screen.getByRole('button', { name: 'Tháng này' });
    expect(inactive.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(inactive);
    expect(screen.getByRole('button', { name: 'Tháng này' }).getAttribute('aria-pressed')).toBe('true');
  });
});
