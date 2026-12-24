import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { addDays, format, subMonths, subWeeks } from 'date-fns';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from './Dashboard';
import { requestAiAction } from '../lib/ai';
import { getLocalDateString, todayDate } from '../utils/date';

const data = vi.hoisted(() => ({ transactions: [] as any[], tasks: [] as any[], budgets: [] as any[], goals: [] as any[], investments: [] as any[], events: [] as any[], debts: [] as any[], errors: {} as Record<string, Error | undefined> }));
const query = vi.hoisted(() => vi.fn());
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { name: 'Lan', avatar: 0 }, theme: 'light' }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string, column?: string, days?: number) => { query(table, column, days); const records = table === 'transactions' ? data.transactions : table === 'tasks' ? data.tasks : table === 'budgets' ? data.budgets : table === 'savings_goals' ? data.goals : table === 'investments' ? data.investments : table === 'events' ? data.events : table === 'debts' ? data.debts : []; return { data: records, isLoading: false, error: data.errors[table] || null, refetch: vi.fn() }; } }));
vi.mock('../lib/ai', () => ({ requestAiAction: vi.fn().mockResolvedValue({ summary: 'Đã nhận' }) }));
vi.mock('recharts', async importOriginal => {
  const original = await importOriginal<typeof import('recharts')>();
  return { ...original, ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>, BarChart: ({ data }: { data: unknown }) => <div data-testid="cash-flow" data-points={JSON.stringify(data)} />, PieChart: ({ children }: { children: ReactNode }) => <div>{children}</div>, Pie: ({ data }: { data: unknown }) => <div data-testid="category-data" data-points={JSON.stringify(data)} />, Tooltip: () => null };
});

afterEach(() => { cleanup(); data.transactions = []; data.tasks = []; data.budgets = []; data.goals = []; data.investments = []; data.events = []; data.debts = []; data.errors = {}; vi.clearAllMocks(); });

const date = (offset = 0) => format(addDays(todayDate(), offset), 'yyyy-MM-dd');
const money = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
function LocationProbe() { const location = useLocation(); return <output data-testid="location">{location.pathname}{location.search}{location.hash}</output>; }
const renderDashboard = (path = '/dashboard') => render(<MemoryRouter initialEntries={[path]}><Dashboard /><LocationProbe /></MemoryRouter>);
const finance = () => within(screen.getByRole('region', { name: 'Tài chính & báo cáo' }));
const points = (id: string) => JSON.parse(screen.getByTestId(id).getAttribute('data-points') || '[]') as { date?: string; name?: string; income?: number; expense?: number; value?: number }[];

const transaction = (id: string, offset: number, type: 'income' | 'expense' | 'transfer', amount: number, category = 'Ăn uống') => ({ id, date: date(offset), type, amount, category });

describe('combined dashboard and reports', () => {
  it('shows one AI panel, its assistant link and empty chart states for the selected period', () => {
    renderDashboard();
    expect(screen.queryByRole('link', { name: 'Mở trợ lý AI để tạo kế hoạch' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Tóm tắt hôm nay bằng AI' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tóm tắt hôm nay bằng AI' }));
    expect(screen.getByRole('link', { name: 'Mở trợ lý AI để tạo kế hoạch' }).getAttribute('href')).toBe('/assistant');
    expect(screen.getByText('Chưa có giao dịch trong kỳ đã chọn.')).toBeTruthy();
    expect(screen.getByText('Chưa có chi tiêu trong kỳ đã chọn.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mở Đầu tư' }).getAttribute('href')).toBe('/investments?tab=investments');
    expect(screen.getByRole('link', { name: 'Mở Quỹ tiết kiệm' }).getAttribute('href')).toBe('/investments?tab=savings');
  });

  it('shows exact rolling ranges and keeps the selected period in the URL', () => {
    renderDashboard();
    const today = todayDate();
    expect(screen.getByRole('button', { name: 'Tháng' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(`Khoảng ngày: ${format(subMonths(today, 1), 'dd/MM/yyyy')} – ${format(today, 'dd/MM/yyyy')} (kỳ gần nhất)`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    expect(screen.getByRole('button', { name: 'Tuần' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(`Khoảng ngày: ${format(subWeeks(today, 1), 'dd/MM/yyyy')} – ${format(today, 'dd/MM/yyyy')} (kỳ gần nhất)`)).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/dashboard?period=week');
    fireEvent.click(screen.getByRole('button', { name: 'Năm' }));
    expect(screen.getByRole('button', { name: 'Năm' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(`Khoảng ngày: ${format(subMonths(today, 12), 'dd/MM/yyyy')} – ${format(today, 'dd/MM/yyyy')} (kỳ gần nhất)`)).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/dashboard?period=year');
    fireEvent.click(screen.getByRole('button', { name: 'Tháng' }));
    expect(screen.getByTestId('location').textContent).toBe('/dashboard');
    expect(query).toHaveBeenCalledWith('transactions', 'date', 366);
  });

  it('uses the same range for totals, savings rate and both charts, excluding transfers and future records', () => {
    data.transactions = [transaction('today', 0, 'income', 1000), transaction('yesterday', -1, 'expense', 200), transaction('travel', -10, 'expense', 50, 'Di chuyển'), transaction('old', -45, 'income', 3000), transaction('outside', -400, 'expense', 9000, 'Ngoài kỳ'), transaction('future', 1, 'income', 8000), transaction('transfer', 0, 'transfer', 700)];
    renderDashboard();
    expect(finance().getByText(`+${money(1000)} ₫`)).toBeTruthy();
    expect(finance().getByText(`${money(250)} ₫`)).toBeTruthy();
    expect(finance().getByText(`${money(750)} ₫`)).toBeTruthy();
    expect(finance().getByText('75.0%')).toBeTruthy();
    expect(points('cash-flow').reduce((sum, point) => sum + (point.income || 0), 0)).toBe(1000);
    expect(points('cash-flow').reduce((sum, point) => sum + (point.expense || 0), 0)).toBe(250);
    expect(points('category-data').map(point => point.name)).toEqual(['Ăn uống', 'Di chuyển']);
    expect(within(finance().getByRole('list', { name: 'Danh mục chi tiêu' })).getByText('80%')).toBeTruthy();
    expect(within(finance().getByRole('list', { name: 'Danh mục chi tiêu' })).getByText('20%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    expect(finance().getByText(`${money(800)} ₫`)).toBeTruthy();
    expect(finance().getByText('80.0%')).toBeTruthy();
    expect(points('cash-flow').reduce((sum, point) => sum + (point.expense || 0), 0)).toBe(200);
    expect(points('category-data').map(point => point.name)).toEqual(['Ăn uống']);
    fireEvent.click(screen.getByRole('button', { name: 'Năm' }));
    expect(finance().getByText(`+${money(4000)} ₫`)).toBeTruthy();
    expect(finance().getByText(`${money(3750)} ₫`)).toBeTruthy();
    expect(finance().getByText('93.8%')).toBeTruthy();
    expect(points('cash-flow').reduce((sum, point) => sum + (point.income || 0), 0)).toBe(4000);
    expect(points('category-data').map(point => point.name)).not.toContain('Ngoài kỳ');
  });

  it('counts debt collections as income and repayments as expense in totals and charts', () => {
    data.transactions = [
      transaction('salary', 0, 'income', 1000),
      { id: 'collect', date: date(0), type: 'transfer', amount: 300, category: 'Nợ', transferDirection: 'debt_collection' },
      { id: 'repay', date: date(0), type: 'transfer', amount: 200, category: 'Nợ', transferDirection: 'debt_payment' },
      { id: 'save', date: date(0), type: 'transfer', amount: 50, category: 'Tiết kiệm', transferDirection: 'deposit' },
    ];
    renderDashboard();
    expect(finance().getByText(`+${money(1300)} ₫`)).toBeTruthy();
    expect(finance().getByText(`${money(200)} ₫`)).toBeTruthy();
    expect(finance().getByText(`${money(1100)} ₫`)).toBeTruthy();
    expect(points('cash-flow').reduce((sum, point) => sum + (point.income || 0), 0)).toBe(1300);
    expect(points('cash-flow').reduce((sum, point) => sum + (point.expense || 0), 0)).toBe(200);
    expect(points('category-data').map(point => point.name)).toEqual(['Nợ']);
  });

  it('keeps budget cycles, savings balances and investment interest separate from the report filter', () => {
    data.transactions = [transaction('today', 0, 'expense', 40), transaction('cycle', -10, 'expense', 20), transaction('prior', -16, 'expense', 100)];
    data.budgets = [{ id: 'budget', name: 'Ăn uống', category: 'Ăn uống', limit: 100, period: 'month', startDate: date(-15) }];
    data.goals = [{ id: 'goal', name: 'Dự phòng', icon: '💰', target: 100, current: 50, color: '#6366f1' }];
    data.investments = [{ id: 'investment', name: 'Sổ', type: 'deposit', quantity: 1, avgPrice: 100, currentPrice: 100, principal: 100, annualRate: 0, startDate: date(-10), maturityDate: date(10), interestReceived: 2 }];
    renderDashboard('/dashboard?period=year');
    const budget = screen.getByRole('region', { name: 'Trạng thái ngân sách' });
    const savings = screen.getByRole('region', { name: 'Quỹ mục tiêu tiết kiệm' });
    const investment = screen.getByRole('region', { name: 'Đầu tư và lãi ngân hàng' });
    expect(within(budget).getByText(`${money(60)} / ${money(100)} ₫`)).toBeTruthy();
    expect(within(budget).getByRole('progressbar', { name: 'Ngân sách: Ăn uống' }).getAttribute('aria-valuenow')).toBe('60');
    expect(within(savings).getByRole('progressbar', { name: 'Quỹ: Dự phòng' }).getAttribute('aria-valuenow')).toBe('50');
    expect(within(savings).getByText(`${money(50)} / ${money(100)} ₫`)).toBeTruthy();
    expect(within(investment).getByText('Vốn đầu tư')).toBeTruthy();
    expect(within(investment).getByText(`${money(100)} ₫`)).toBeTruthy();
    expect(within(investment).getByText(`${money(102)} ₫`)).toBeTruthy();
    expect(within(investment).getByText(`${money(2)} ₫`)).toBeTruthy();
    expect(within(investment).getByText('Lãi ước tính chưa nhận')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    expect(within(budget).getByText(`${money(60)} / ${money(100)} ₫`)).toBeTruthy();
    expect(within(savings).getByText(`${money(50)} / ${money(100)} ₫`)).toBeTruthy();
    expect(within(investment).getByText(`${money(102)} ₫`)).toBeTruthy();
  });

  it('offers explicit daily and finance AI scopes in the same panel without sending unselected data', async () => {
    data.tasks = [{ id: 'task', title: 'Việc riêng', dueDate: date(), completed: false }];
    data.goals = [{ id: 'goal', name: 'Dự phòng', icon: '💰', target: 100, current: 50 }];
    data.investments = [{ id: 'asset', name: 'VNM', type: 'stock', quantity: 1, avgPrice: 100, currentPrice: 120 }];
    renderDashboard();
    fireEvent.click(screen.getByRole('button', { name: 'Tóm tắt hôm nay bằng AI' }));
    expect(requestAiAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    expect(screen.getByRole('alert').textContent).toContain('Hãy chọn ít nhất một phạm vi dữ liệu');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Công việc hôm nay' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    await waitFor(() => expect(requestAiAction).toHaveBeenCalledTimes(1));
    expect(vi.mocked(requestAiAction).mock.calls[0][0]).toMatchObject({ action: 'dashboard_summary', data: [{ label: 'Công việc hôm nay', value: expect.stringContaining('Việc riêng') }] });
    fireEvent.click(screen.getByRole('button', { name: 'Giải thích tài chính' }));
    expect(screen.queryByRole('checkbox', { name: 'Công việc hôm nay' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Thu/chi kỳ tháng' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Quỹ: Dự phòng' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Đầu tư & lãi ngân hàng' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Thu/chi kỳ tháng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    await waitFor(() => expect(requestAiAction).toHaveBeenCalledTimes(2));
    expect(vi.mocked(requestAiAction).mock.calls[1][0]).toMatchObject({ action: 'finance_explain', data: [{ label: 'Thu/chi kỳ tháng', value: expect.stringContaining('Khoảng') }] });
    expect(vi.mocked(requestAiAction).mock.calls[1][0].data).toHaveLength(1);
  });

  it('exposes task progress and preserves actionable warnings', () => {
    const today = getLocalDateString();
    data.tasks = [{ id: 'task', title: 'Hoàn tất', dueDate: today, completed: true, completedAt: `${today}T12:00:00` }, { id: 'overdue', title: 'Việc trễ', dueDate: date(-2), completed: false }];
    data.debts = [{ id: 'debt', dueDate: date(-2), completed: false }];
    renderDashboard();
    expect(screen.getByRole('progressbar', { name: 'Tiến độ công việc hôm nay' }).getAttribute('aria-valuenow')).toBe('100');
    expect(screen.getByRole('link', { name: /Quá hạn \(1\)/ }).getAttribute('href')).toBe('/tasks?filter=overdue');
    expect(screen.getByRole('region', { name: 'Cảnh báo' }).textContent).toContain('Có khoản nợ quá hạn');
  });

  it('does not present zeros as known data when transactions cannot be loaded', () => {
    data.errors.transactions = new Error('offline');
    data.budgets = [{ id: 'budget', name: 'Ăn uống', category: 'Ăn uống', limit: 100, period: 'month', startDate: date(-15) }];
    renderDashboard();
    expect(finance().getAllByText('—')).toHaveLength(4);
    expect(finance().getAllByText('Dữ liệu tài chính chưa sẵn sàng.')).toHaveLength(2);
    expect(screen.getByRole('progressbar', { name: 'Ngân sách: Ăn uống' }).getAttribute('aria-valuenow')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('offline');
  });
});
