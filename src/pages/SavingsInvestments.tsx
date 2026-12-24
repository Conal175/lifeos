import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, Banknote, CalendarClock, PiggyBank, Plus, TrendingUp } from 'lucide-react';
import { DataFeedback } from '../components/DataFeedback';
import { useTableData } from '../hooks/useData';
import type { Investment, SavingsGoal } from '../types';
import { investmentMetrics, investmentTypeLabel, isInterestInvestment, summarizeInvestments } from '../../shared/investments';
import { getSavingsTab, INVESTMENTS_CREATE_PATH, INVESTMENTS_TAB_PATH, legacySavingsSearch, SAVINGS_CREATE_PATH, SAVINGS_ROUTE, SAVINGS_TAB_PATH, savingsTabPath, type SavingsTab } from '../utils/savings-navigation';
import { Goals } from './Goals';
import { Investments } from './Investments';

const money = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const balance = (value: number) => Number.isFinite(value) ? value : 0;
const tabs: { id: SavingsTab; label: string }[] = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'savings', label: 'Quỹ tiết kiệm' },
  { id: 'investments', label: 'Đầu tư' },
];

export function LegacySavingsRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: SAVINGS_ROUTE, search: legacySavingsSearch(location.search), hash: location.hash }} replace />;
}

function SavingsOverview() {
  const { data: goals = [], isLoading: goalsLoading, error: goalsError, refetch: retryGoals } = useTableData<SavingsGoal>('savings_goals');
  const { data: investments = [], isLoading: investmentsLoading, error: investmentsError, refetch: retryInvestments } = useTableData<Investment>('investments');
  const saved = goals.reduce((sum, goal) => sum + balance(goal.current), 0);
  const target = goals.reduce((sum, goal) => sum + balance(goal.target), 0);
  const portfolio = summarizeInvestments(investments);

  return <>
    <DataFeedback error={goalsError || investmentsError} onRetry={() => { if (goalsError) retryGoals(); if (investmentsError) retryInvestments(); }} />
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Tổng quan số dư và đầu tư">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800"><div className="flex items-center justify-between gap-2"><p className="text-sm font-medium text-slate-600 dark:text-slate-300">Số dư quỹ tiết kiệm</p><PiggyBank className="h-5 w-5 text-indigo-500" aria-hidden="true" /></div><p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{goalsError && !goals.length || goalsLoading ? '—' : `${money(saved)} ₫`}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{goalsLoading ? 'Đang tải quỹ…' : `${goals.length} quỹ · Mục tiêu ${money(target)} ₫`}</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800"><div className="flex items-center justify-between gap-2"><p className="text-sm font-medium text-slate-600 dark:text-slate-300">Giá trị đầu tư</p><TrendingUp className="h-5 w-5 text-indigo-500" aria-hidden="true" /></div><p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{investmentsError && !investments.length || investmentsLoading ? '—' : `${money(portfolio.value)} ₫`}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{investmentsLoading ? 'Đang tải danh mục…' : `${investments.length} tài sản · Vốn ${money(portfolio.capital)} ₫`}</p></div>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25"><div className="flex items-center justify-between gap-2"><p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">Lãi ngân hàng đã nhận</p><Banknote className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" /></div><p className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-300">{investmentsError && !investments.length || investmentsLoading ? '—' : `${money(portfolio.received)} ₫`}</p><p className="mt-1 text-xs text-emerald-800/80 dark:text-emerald-300/80">Chỉ tính lãi đã ghi nhận.</p></div>
      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/25"><div className="flex items-center justify-between gap-2"><p className="text-sm font-medium text-indigo-800 dark:text-indigo-300">Lãi ước tính chưa nhận</p><CalendarClock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" /></div><p className="mt-2 text-2xl font-bold text-indigo-700 dark:text-indigo-300">{investmentsError && !investments.length || investmentsLoading ? '—' : `${money(portfolio.pendingAccrued)} ₫`}</p><p className="mt-1 text-xs text-indigo-800/80 dark:text-indigo-300/80">Đến hôm nay; không cộng vào giá trị đầu tư.</p></div>
    </div>
    <p className="text-sm text-slate-600 dark:text-slate-400">Quỹ và danh mục được tính riêng để tránh cộng trùng nếu bạn theo dõi cùng một khoản tiền ở cả hai nơi.</p>

    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <section aria-label="Quỹ tiết kiệm" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><PiggyBank className="h-5 w-5 text-indigo-500" aria-hidden="true" /> Quỹ tiết kiệm</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Theo dõi mục tiêu, nạp/rút và lịch sử quỹ.</p></div><Link to={SAVINGS_CREATE_PATH} className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"><Plus className="h-4 w-4" /> Tạo quỹ mới</Link></div>
        {goalsLoading ? <p role="status" className="mt-4 text-sm text-slate-500">Đang tải quỹ…</p> : goalsError && !goals.length ? <p className="mt-4 text-sm text-slate-500">Không thể hiển thị quỹ tiết kiệm.</p> : goals.length === 0 ? <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Chưa có quỹ tiết kiệm.</p> : <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-700">{goals.slice(0, 3).map(goal => <li key={goal.id} className="flex items-center justify-between gap-3 py-3"><div className="flex min-w-0 items-center gap-2"><span className="text-xl" aria-hidden="true">{goal.icon || '💰'}</span><div className="min-w-0"><p className="truncate font-medium text-slate-900 dark:text-white">{goal.name}</p><p className="text-xs text-slate-500 dark:text-slate-400">Mục tiêu {money(balance(goal.target))} ₫</p></div></div><p className="shrink-0 text-sm font-semibold text-indigo-600 dark:text-indigo-400">{money(balance(goal.current))} ₫</p></li>)}</ul>}
        <Link to={SAVINGS_TAB_PATH} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Mở quỹ tiết kiệm <ArrowRight className="h-4 w-4" /></Link>
      </section>

      <section aria-label="Danh mục đầu tư" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><TrendingUp className="h-5 w-5 text-indigo-500" aria-hidden="true" /> Danh mục đầu tư</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Chứng khoán, quỹ, sổ tiết kiệm và lãi ngân hàng.</p></div><Link to={INVESTMENTS_CREATE_PATH} className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"><Plus className="h-4 w-4" /> Thêm tài sản</Link></div>
        {investmentsLoading ? <p role="status" className="mt-4 text-sm text-slate-500">Đang tải danh mục…</p> : investmentsError && !investments.length ? <p className="mt-4 text-sm text-slate-500">Không thể hiển thị danh mục đầu tư.</p> : investments.length === 0 ? <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Chưa có tài sản đầu tư.</p> : <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-700">{investments.slice(0, 3).map(investment => <li key={investment.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate font-medium text-slate-900 dark:text-white">{investment.name}</p><p className="text-xs text-slate-500 dark:text-slate-400">{investmentTypeLabel(investment.type)}{isInterestInvestment(investment.type) && investment.maturityDate ? ` · Đáo hạn ${investment.maturityDate.split('T')[0].split('-').reverse().join('/')}` : ''}</p></div><p className="shrink-0 text-sm font-semibold text-indigo-600 dark:text-indigo-400">{money(investmentMetrics(investment).value)} ₫</p></li>)}</ul>}
        <Link to={INVESTMENTS_TAB_PATH} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Mở danh mục đầu tư <ArrowRight className="h-4 w-4" /></Link>
      </section>
    </div>
  </>;
}

export function SavingsInvestments() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = getSavingsTab(searchParams.get('tab'));
  const openCreate = searchParams.get('new') === '1';
  const closeCreate = () => {
    if (!searchParams.has('new')) return;
    const next = new URLSearchParams(searchParams); next.delete('new'); setSearchParams(next, { replace: true });
  };

  return <div className="space-y-6 p-4 md:p-6">
    <div><h1 className="text-2xl font-bold text-gray-900 dark:text-white">Tiết kiệm & Đầu tư</h1><p className="mt-1 text-gray-500 dark:text-gray-400">Quản lý quỹ mục tiêu và danh mục tài sản trong cùng một nơi.</p></div>
    <nav aria-label="Mục tiết kiệm và đầu tư" className="flex w-full gap-1 overflow-x-auto rounded-xl bg-gray-100 p-1 dark:bg-gray-800 sm:w-fit">
      {tabs.map(item => <Link key={item.id} to={savingsTabPath(item.id)} aria-current={tab === item.id ? 'page' : undefined} className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors ${tab === item.id ? 'bg-white text-indigo-600 shadow-sm dark:bg-gray-700 dark:text-indigo-300' : 'text-gray-600 hover:text-indigo-600 dark:text-gray-300 dark:hover:text-indigo-300'}`}>{item.label}</Link>)}
    </nav>
    {tab === 'overview' && <SavingsOverview />}
    {tab === 'savings' && <Goals embedded openCreateOnMount={openCreate} onCreateClose={closeCreate} />}
    {tab === 'investments' && <Investments embedded openCreateOnMount={openCreate} onCreateClose={closeCreate} />}
  </div>;
}
