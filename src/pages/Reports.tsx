import { useState, useMemo } from 'react';
import { useTableData } from '../hooks/useData';
import { Transaction, Task, Budget, SavingsGoal, Investment } from '../types';
import { Link } from 'react-router-dom';
import { summarizeInvestments } from '../../shared/investments';
import { INVESTMENTS_TAB_PATH, SAVINGS_TAB_PATH } from '../utils/savings-navigation';
import { getLocalDateString } from '../utils/date';
import { endOfDay, format, subMonths, subWeeks } from 'date-fns';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel } from '../components/AiActionPanel';
import { getBudgetSpent, summarizeTransactions } from '../utils/finance';
import { parseLocalDate, todayDate } from '../utils/date';

export function Reports() {
  const { data: transactions = [], isLoading: l1, error: transactionError, refetch: retryTransactions } = useTableData<Transaction>('transactions', 'date', 365);
  const { isLoading: l2, error: taskError, refetch: retryTasks } = useTableData<Task>('tasks');
  const { data: budgets = [], isLoading: l3, error: budgetError, refetch: retryBudgets } = useTableData<Budget>('budgets');
  const { data: savingsGoals = [], isLoading: l4, error: goalsError, refetch: retryGoals } = useTableData<SavingsGoal>('savings_goals');
  const { data: investments = [], isLoading: l5, error: investmentError, refetch: retryInvestments } = useTableData<Investment>('investments');
  const isLoading = l1 || l2 || l3 || l4 || l5;
  const portfolio = summarizeInvestments(investments, getLocalDateString());

  const [period, setPeriod] = useState<'week' | 'month' | 'year'>('month');
  const now = useMemo(() => todayDate(), []);

  const budgetsWithCalculatedSpent = useMemo(() => budgets.map(budget => ({ ...budget, spent: getBudgetSpent(budget, transactions).spent })), [budgets, transactions]);

  const rangeStart = useMemo(() => period === 'week' ? subWeeks(now, 1) : period === 'month' ? subMonths(now, 1) : subMonths(now, 12), [now, period]);
  const rangeLabel = `${format(rangeStart, 'dd/MM/yyyy')} – ${format(now, 'dd/MM/yyyy')}`;
  const filteredTransactions = useMemo(() => transactions.filter(t => { const date = parseLocalDate(t.date); return date >= rangeStart && date <= endOfDay(now); }), [transactions, rangeStart, now]);

  const { income: totalIncome, expense: totalExpense, net, savingsRate } = summarizeTransactions(filteredTransactions);
  const financeUnavailable = Boolean(transactionError && transactions.length === 0);

  if (isLoading) return <div className="p-6 flex justify-center items-center"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>;

  return (
    <div className="p-6 space-y-6">
      <DataFeedback error={transactionError || taskError || budgetError || goalsError || investmentError} onRetry={() => { if (transactionError) retryTransactions(); if (taskError) retryTasks(); if (budgetError) retryBudgets(); if (goalsError) retryGoals(); if (investmentError) retryInvestments(); }} />
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div><h1 className="text-2xl font-bold text-gray-900 dark:text-white">📊 Báo cáo & Thống kê</h1><p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Khoảng ngày: {rangeLabel} (kỳ gần nhất)</p></div>
        <div className="flex gap-2">
          <div className="flex border dark:border-gray-600 rounded-lg overflow-hidden">
            {(['week', 'month', 'year'] as const).map(p => (
              <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} className={`px-4 py-2 text-sm transition-colors ${period === p ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-gray-800 hover:bg-gray-50'}`}>
                {p === 'week' ? 'Tuần' : p === 'month' ? 'Tháng' : 'Năm'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <AiActionPanel actions={['finance_explain']} title="AI giải thích báo cáo" description="Chọn các phần báo cáo bạn muốn gửi; AI chỉ giải thích số liệu đã tính, không tự sửa dữ liệu." optionLabel="Chọn phần báo cáo" options={[{ id: 'totals', label: `Thu/chi kỳ ${period === 'week' ? 'tuần' : period === 'month' ? 'tháng' : 'năm'}`, value: `Khoảng ${rangeLabel}; tổng thu ${totalIncome} ₫; tổng chi ${totalExpense} ₫; chênh lệch ${net} ₫; tỷ lệ tiết kiệm ${savingsRate.toFixed(1)}%; không có số dư đầu kỳ/tài khoản.` }, ...(investments.length ? [{ id: 'portfolio', label: 'Đầu tư & lãi ngân hàng', value: `Hiện tại: vốn ${portfolio.capital} ₫; giá trị ${portfolio.value} ₫; lãi đã nhận ${portfolio.received} ₫; lãi ước tính chưa nhận ${portfolio.pendingAccrued} ₫; không tính vào thu/chi.` }] : []), ...budgetsWithCalculatedSpent.slice(0, 9).map(budget => ({ id: budget.id, label: `Ngân sách: ${budget.name}`, value: `Đã chi ${budget.spent} ₫ / ${budget.limit} ₫ trong chu kỳ hiện tại.` })), ...savingsGoals.slice(0, 9).map(goal => ({ id: goal.id, label: `Quỹ: ${goal.name}`, value: `Hiện có ${goal.current} ₫ / mục tiêu ${goal.target} ₫.` }))]} />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
        <div className="bg-white dark:bg-gray-800 p-4 rounded-xl border dark:border-gray-700"><p className="text-gray-500">Thu – chi trong kỳ</p><p className="text-xl font-bold dark:text-white">{financeUnavailable ? '—' : `${net.toLocaleString('vi-VN')} ₫`}</p><p className="text-xs text-gray-500">Không có số dư đầu kỳ/tài khoản.</p></div>
        <div className="bg-white dark:bg-gray-800 p-4 rounded-xl border dark:border-gray-700"><p className="text-gray-500">Tổng thu / Tổng chi</p><p className="text-xl font-bold dark:text-white">{financeUnavailable ? '—' : `${totalIncome.toLocaleString('vi-VN')} / ${totalExpense.toLocaleString('vi-VN')} ₫`}</p></div>
        <div className="bg-white dark:bg-gray-800 p-4 rounded-xl border dark:border-gray-700"><p className="text-gray-500">Tỷ lệ tiết kiệm</p><p className="text-xl font-bold dark:text-white">{financeUnavailable ? '—' : `${savingsRate.toFixed(1)}%`}</p></div>
      </div>
      <section aria-label="Đầu tư và lãi ngân hàng" className="rounded-xl border bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold text-gray-900 dark:text-white">Đầu tư & lãi ngân hàng</h2><p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Giá trị hiện tại, không phụ thuộc kỳ báo cáo và không cộng vào thu/chi.</p></div><Link to={INVESTMENTS_TAB_PATH} className="text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Mở Đầu tư</Link></div>{investmentError ? <p className="mt-3 text-sm text-gray-500">Không thể hiển thị danh mục.</p> : investments.length === 0 ? <p className="mt-3 text-sm text-gray-500">Chưa có tài sản đầu tư.</p> : <div className="mt-4 grid grid-cols-2 gap-3 text-sm lg:grid-cols-4"><div><p className="text-gray-500">Vốn đầu tư</p><p className="font-semibold dark:text-white">{portfolio.capital.toLocaleString('vi-VN')} ₫</p></div><div><p className="text-gray-500">Giá trị hiện tại</p><p className="font-semibold dark:text-white">{portfolio.value.toLocaleString('vi-VN')} ₫</p></div><div><p className="text-gray-500">Lãi đã nhận</p><p className="font-semibold text-emerald-600 dark:text-emerald-400">{portfolio.received.toLocaleString('vi-VN')} ₫</p></div><div><p className="text-gray-500">Lãi ước tính chưa nhận</p><p className="font-semibold text-indigo-600 dark:text-indigo-400">{portfolio.pendingAccrued.toLocaleString('vi-VN')} ₫</p></div></div>}</section>
      {/* Hiển thị Tiến độ Ngân sách với mảng đã được tính lại */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
        <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
          <h3 className="font-semibold mb-4 text-gray-900 dark:text-white">📋 Trạng thái Ngân sách (Chu kỳ hiện tại)</h3>
          {budgetsWithCalculatedSpent.length === 0 ? <p className="text-gray-500 text-sm">{budgetError ? 'Không thể hiển thị ngân sách.' : 'Chưa có ngân sách'}</p> : budgetsWithCalculatedSpent.map(b => {
            const pct = Math.min((b.spent / b.limit) * 100, 100);
            const color = pct >= 100 ? '#ef4444' : pct >= 80 ? '#eab308' : '#22c55e';
            return (
              <div key={b.id} className="mb-4">
                <div className="flex justify-between text-sm mb-1">
                  <span className="font-medium text-gray-900 dark:text-white">{b.name}</span>
                  <span className="text-gray-500">{financeUnavailable ? '—' : `${b.spent.toLocaleString('vi-VN')} / ${b.limit.toLocaleString('vi-VN')} ₫`}</span>
                </div>
                <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-3"><div className="h-3 rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} /></div>
                <p className="text-right text-xs mt-0.5" style={{ color }}>{financeUnavailable ? '—' : `${pct.toFixed(0)}%`}</p>
              </div>
            );
          })}
        </div>
        
        {/* Phần Quỹ Tiết kiệm */}
        <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-gray-900 dark:text-white">🎯 Quỹ mục tiêu tiết kiệm</h3><Link to={SAVINGS_TAB_PATH} className="text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Mở Quỹ tiết kiệm</Link></div>
          {savingsGoals.length === 0 ? <p className="text-gray-500 text-sm">{goalsError ? 'Không thể hiển thị quỹ.' : 'Chưa có quỹ'}</p> : savingsGoals.map(g => {
            const pct = Math.min((g.current / g.target) * 100, 100);
            return (
              <div key={g.id} className="mb-4">
                <div className="flex justify-between text-sm mb-1">
                  <span className="font-medium text-gray-900 dark:text-white">{g.icon} {g.name}</span>
                  <span className="text-gray-500">{g.current.toLocaleString('vi-VN')} / {g.target.toLocaleString('vi-VN')} ₫</span>
                </div>
                <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-3"><div className="h-3 rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: g.color }} /></div>
                <p className="text-right text-xs mt-0.5" style={{ color: g.color }}>{pct.toFixed(0)}%</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
