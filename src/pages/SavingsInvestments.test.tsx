import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegacySavingsRedirect, SavingsInvestments } from './SavingsInvestments';

const data = vi.hoisted(() => ({ goals: [] as any[], investments: [] as any[], movements: [] as any[], goalsError: null as Error | null, investmentsError: null as Error | null, refetchGoals: vi.fn(), refetchInvestments: vi.fn(), add: vi.fn(), update: vi.fn(), remove: vi.fn(), movement: vi.fn(), deleteGoal: vi.fn() }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'savings_goals' ? data.goals : table === 'investments' ? data.investments : table === 'savings_movements' ? data.movements : [], isLoading: false, error: table === 'savings_goals' ? data.goalsError : table === 'investments' ? data.investmentsError : null, refetch: table === 'savings_goals' ? data.refetchGoals : data.refetchInvestments, mutationError: null, isSaving: false, addRecord: data.add, updateRecord: data.update, deleteRecord: data.remove }) }));
vi.mock('../lib/supabase', () => ({ applySavingsMovement: data.movement, deleteSavingsGoalRecord: data.deleteGoal }));

const goal = { id: 'fund', userId: 'user-1', name: 'Du lịch', icon: '✈️', target: 1000, current: 300, deadline: '2026-12-31', color: '#6366f1' };
const investment = { id: 'asset', userId: 'user-1', name: 'VNM', type: 'stock', quantity: 10, avgPrice: 100, currentPrice: 120 };
const deposit = { id: 'deposit', userId: 'user-1', name: 'Sổ 6 tháng', type: 'deposit', quantity: 1, avgPrice: 1000, currentPrice: 1000, principal: 1000, annualRate: 5, startDate: '2026-01-01', maturityDate: '2026-07-01', interestReceived: 50 };

function page(path = '/investments') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes><Route path="/goals" element={<LegacySavingsRedirect />} /><Route path="/investments" element={<><SavingsInvestments /><LocationProbe /></>} /></Routes></MemoryRouter></QueryClientProvider>);
}
function LocationProbe() { const location = useLocation(); return <output aria-label="Vị trí hiện tại">{location.pathname}{location.search}{location.hash}</output>; }

beforeEach(() => { data.goals = [goal]; data.investments = [investment, deposit]; data.movements = []; data.goalsError = null; data.investmentsError = null; data.add.mockReset(); data.add.mockResolvedValue(true); data.update.mockReset(); data.update.mockResolvedValue(true); data.remove.mockReset(); data.remove.mockResolvedValue(true); data.movement.mockReset(); data.movement.mockResolvedValue('movement'); data.deleteGoal.mockReset(); data.deleteGoal.mockResolvedValue(undefined); data.refetchGoals.mockReset(); data.refetchInvestments.mockReset(); });
afterEach(cleanup);

describe('combined savings and investments', () => {
  it('shows one overview with separate balances, previews and links to both existing sections', () => {
    page();
    expect(screen.getByRole('heading', { level: 1, name: 'Tiết kiệm & Đầu tư' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Mục tiết kiệm và đầu tư' });
    expect(within(nav).getByRole('link', { name: 'Tổng quan' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Quỹ tiết kiệm' }).getAttribute('href')).toBe('/investments?tab=savings');
    expect(within(nav).getByRole('link', { name: 'Đầu tư' }).getAttribute('href')).toBe('/investments?tab=investments');
    const summary = screen.getByLabelText('Tổng quan số dư và đầu tư');
    expect(summary.textContent).toContain('300 ₫'); expect(summary.textContent).toContain('2.250 ₫'); expect(summary.textContent).toContain('50 ₫'); expect(summary.textContent).not.toContain('2.550 ₫');
    expect(screen.getByText(/không cộng trùng|tránh cộng trùng/)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Quỹ tiết kiệm' })).getByText('Du lịch')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Danh mục đầu tư' })).getByText('VNM')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Danh mục đầu tư' })).getByText('Sổ 6 tháng')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Tạo quỹ mới' }).getAttribute('href')).toBe('/investments?tab=savings&new=1');
    expect(screen.getByRole('link', { name: 'Thêm tài sản' }).getAttribute('href')).toBe('/investments?tab=investments&new=1');
  });

  it('opens existing savings and investment operations in their tabs', () => {
    page('/investments?tab=savings');
    expect(screen.getByRole('heading', { level: 2, name: 'Quỹ tiết kiệm' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lịch sử nạp/rút' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nạp tiền' }));
    expect(screen.getByLabelText('Số tiền nạp hoặc rút')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    fireEvent.click(screen.getByRole('link', { name: 'Đầu tư' }));
    expect(screen.getByRole('heading', { level: 2, name: /Quản lý Đầu tư/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sửa tài sản: VNM' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lịch sử nạp/rút' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Đầu tư' }).getAttribute('aria-current')).toBe('page');
  });

  it('opens create forms from overview and removes the one-time query when canceled', () => {
    page();
    fireEvent.click(screen.getByRole('link', { name: 'Tạo quỹ mới' }));
    expect(screen.getByRole('dialog', { name: 'Tạo quỹ' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hủy' }));
    expect(screen.getByLabelText('Vị trí hiện tại').textContent).toBe('/investments?tab=savings');
    fireEvent.click(screen.getByRole('link', { name: 'Tổng quan' }));
    fireEvent.click(screen.getByRole('link', { name: 'Thêm tài sản' }));
    expect(screen.getByRole('dialog', { name: '➕ Thêm tài sản mới' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hủy' }));
    expect(screen.getByLabelText('Vị trí hiện tại').textContent).toBe('/investments?tab=investments');
  });

  it('redirects old savings bookmarks to the savings tab without dropping other parameters or fragments', () => {
    page('/goals?source=bookmark#history');
    expect(screen.getByLabelText('Vị trí hiện tại').textContent).toBe('/investments?source=bookmark&tab=savings#history');
    expect(screen.getByRole('heading', { level: 2, name: 'Quỹ tiết kiệm' })).toBeTruthy();
  });

  it('shows independent retry and empty states instead of presenting failed data as zero', () => {
    data.goals = []; data.investments = []; data.goalsError = new Error('Failed to fetch');
    page();
    expect(screen.getByText('Không thể hiển thị quỹ tiết kiệm.')).toBeTruthy();
    expect(screen.getByText('Chưa có tài sản đầu tư.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(data.refetchGoals).toHaveBeenCalledOnce();
    expect(data.refetchInvestments).not.toHaveBeenCalled();
  });
});
