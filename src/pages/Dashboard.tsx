import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { Link, useSearchParams } from 'react-router-dom';
import { useTableData } from '../hooks/useData';
import { Transaction, Task, SavingsGoal, Event, Debt, Investment, Budget } from '../types';
import { Wallet, ArrowUpRight, ArrowDownRight, Target, AlertTriangle, ChevronRight, Hand, User, BarChart3, CalendarDays, ListChecks, Plus } from 'lucide-react';
import { PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { format } from 'date-fns';
import { vi } from 'date-fns/locale';
import { getLocalDateString, getDaysFromNow, isDateOverdue, parseToLocalDateString, todayDate, calendarDate } from '../utils/date';
import { getBudgetSpent, summarizeTransactions } from '../utils/finance';
import { dashboardCashFlow, dashboardExpenseCategories, dashboardFinanceRange, dashboardPeriod, dashboardTransactions, DASHBOARD_PERIOD_LABELS, DASHBOARD_PERIODS, DASHBOARD_TRANSACTION_DAYS } from '../utils/dashboard-finance';
import { summarizeInvestments } from '../../shared/investments';
import { INVESTMENTS_TAB_PATH, SAVINGS_TAB_PATH } from '../utils/savings-navigation';
import { DataFeedback } from '../components/DataFeedback';
import { eventTime, getEventOccurrence } from '../utils/calendar';
import { AiActionPanel } from '../components/AiActionPanel';

const avatars = ['👤', '👨', '👩', '🧑', '👨‍💼', '👩‍💼'];
const categoryColors = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308'];
const money = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const percentage = (value: number, target: number) => target > 0 ? Math.max(0, Math.min(value / target * 100, 100)) : 0;

export function Dashboard() {
  const { user, theme } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const period = dashboardPeriod(searchParams.get('period'));
  const today = getLocalDateString();
  const range = useMemo(() => dashboardFinanceRange(period), [period, today]);
  const rangeLabel = `${format(range.start, 'dd/MM/yyyy')} – ${format(range.end, 'dd/MM/yyyy')}`;
  const periodLabel = DASHBOARD_PERIOD_LABELS[period].toLocaleLowerCase('vi');

  const { data: transactions = [], isLoading: loadingTx, error: transactionError, refetch: retryTransactions } = useTableData<Transaction>('transactions', 'date', DASHBOARD_TRANSACTION_DAYS);
  const { data: tasks = [], isLoading: loadingTasks, error: taskError, refetch: retryTasks } = useTableData<Task>('tasks');
  const { data: savingsGoals = [], isLoading: loadingGoals, error: goalsError, refetch: retryGoals } = useTableData<SavingsGoal>('savings_goals');
  const { data: events = [], error: eventError, refetch: retryEvents } = useTableData<Event>('events');
  const { data: debts = [], error: debtError, refetch: retryDebts } = useTableData<Debt>('debts');
  const { data: investments = [], isLoading: loadingInvestments, error: investmentError, refetch: retryInvestments } = useTableData<Investment>('investments');
  const { data: budgets = [], isLoading: loadingBudgets, error: budgetError, refetch: retryBudgets } = useTableData<Budget>('budgets');
  const portfolio = summarizeInvestments(investments, today);
  const budgetsWithCalculatedSpent = useMemo(() => budgets.map(budget => ({ ...budget, spent: getBudgetSpent(budget, transactions, today).spent })), [budgets, transactions, today]);
  const filteredTransactions = useMemo(() => dashboardTransactions(transactions, range), [transactions, range]);
  const { income: totalIncome, expense: totalExpense, net: balance, savingsRate } = summarizeTransactions(filteredTransactions);
  const cashFlowData = useMemo(() => dashboardCashFlow(filteredTransactions, period, range), [filteredTransactions, period, range]);
  const pieData = useMemo(() => dashboardExpenseCategories(filteredTransactions).map((item, index) => ({ ...item, color: categoryColors[index % categoryColors.length] })), [filteredTransactions]);
  const financeUnavailable = Boolean(transactionError && transactions.length === 0);

  const todayTasks = tasks.filter(task => task.dueDate?.split('T')[0] === today).length;
  const completedToday = tasks.filter(task => task.completedAt && parseToLocalDateString(task.completedAt) === today).length;
  const todayEvents = events.filter(event => getEventOccurrence(event, today));
  const todayOpenTasks = tasks.filter(task => task.dueDate?.split('T')[0] === today && !task.completed && task.status !== 'done');
  const overdueTasks = tasks.filter(task => !task.completed && task.status !== 'done' && isDateOverdue(task.dueDate, today));
  const overdueDebts = debts.filter(debt => !debt.completed && isDateOverdue(debt.dueDate, today));
  const upcomingEvents = Array.from({ length: 7 }, (_, index) => getDaysFromNow(index)).flatMap(day => events.filter(event => getEventOccurrence(event, day)).map(event => ({ event, day }))).filter((item, index, items) => items.findIndex(other => other.event.id === item.event.id) === index).sort((a, b) => calendarDate(a.day).localeCompare(calendarDate(b.day)) || eventTime(a.event.startDate, '08:00').localeCompare(eventTime(b.event.startDate, '08:00')));
  const taskCompletionToday = todayTasks > 0 ? Math.min(completedToday / todayTasks * 100, 100) : 0;
  const warningBudgets = financeUnavailable ? [] : budgetsWithCalculatedSpent.filter(budget => budget.limit > 0 && budget.spent / budget.limit >= 0.8);
  const financeFact = financeUnavailable ? `Khoảng ${rangeLabel}; dữ liệu giao dịch chưa sẵn sàng.` : `Khoảng ${rangeLabel}; tổng thu ${totalIncome} ₫; tổng chi ${totalExpense} ₫; chênh lệch ${balance} ₫; tỷ lệ tiết kiệm ${savingsRate.toFixed(1)}%; không có số dư đầu kỳ/tài khoản.`;
  const budgetFact = (budget: Budget) => financeUnavailable ? `Giới hạn ${budget.limit} ₫; dữ liệu giao dịch chưa sẵn sàng để tính chu kỳ hiện tại.` : `Đã chi ${budget.spent} ₫ / ${budget.limit} ₫ trong chu kỳ hiện tại.`;

  if (loadingTx || loadingTasks) return <div className="p-6 flex justify-center items-center h-64"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" role="status" aria-label="Đang tải tổng quan"></div></div>;

  return (
    <div className="lifeos-page p-4 sm:p-6 lg:p-8 space-y-6">
      <DataFeedback error={transactionError || taskError || goalsError || eventError || debtError || investmentError || budgetError} onRetry={() => { if (transactionError) retryTransactions(); if (taskError) retryTasks(); if (goalsError) retryGoals(); if (eventError) retryEvents(); if (debtError) retryDebts(); if (investmentError) retryInvestments(); if (budgetError) retryBudgets(); }} />
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-400">Tổng quan của bạn</p>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-3xl">Chào {user?.name || 'Bạn'}! <Hand className="ml-1 inline h-6 w-6 align-[-3px] text-amber-500 sm:h-7 sm:w-7" aria-hidden="true" /></h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400 sm:text-base">{format(todayDate(), "EEEE, dd 'tháng' MM, yyyy", { locale: vi })}</p>
        </div>
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-100 to-purple-100 text-2xl shadow-sm dark:from-indigo-900 dark:to-purple-900 sm:h-14 sm:w-14" aria-hidden="true">{user?.avatar ? avatars[user.avatar] : <User className="h-6 w-6 text-indigo-600 dark:text-indigo-300" />}</div>
      </div>

      <div className="lifeos-ai-hero relative overflow-hidden rounded-2xl p-6 text-white sm:p-7">
        <div className="pointer-events-none absolute -right-10 -top-20 h-56 w-56 rounded-full bg-white/10 blur-3xl" aria-hidden="true" />
        <div className="relative flex items-center justify-between gap-4 mb-4">
          <div><h2 className="text-lg font-semibold sm:text-xl">Tiến độ hôm nay</h2><p className="mt-1 text-xs text-indigo-100 sm:text-sm">Từng bước nhỏ đều tạo nên sự khác biệt.</p></div>
          <span className="text-3xl font-bold sm:text-4xl">{taskCompletionToday.toFixed(0)}%</span>
        </div>
        <div role="progressbar" aria-label="Tiến độ công việc hôm nay" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(taskCompletionToday)} className="relative h-3 w-full rounded-full bg-white/25"><div className="h-3 rounded-full bg-white transition-all" style={{ width: `${taskCompletionToday}%` }} /></div>
        <div className="relative mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-indigo-50">
          <span>{todayTasks} việc</span><span aria-hidden="true">•</span><span>{completedToday} hoàn thành</span><span aria-hidden="true">•</span><span>{todayEvents.length} sự kiện</span>
        </div>
      </div>

      <section className="lifeos-panel p-4 sm:p-5" aria-label="Hành động hôm nay"><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-slate-900 dark:text-white">Hành động hôm nay</h2><Link to="/tasks?new=1" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"><Plus className="h-4 w-4" /> Thêm công việc</Link></div><div className="grid gap-3 md:grid-cols-3"><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><Link to="/tasks?filter=today" className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-900 dark:text-white"><span className="flex items-center gap-2"><ListChecks className="h-4 w-4 text-indigo-500" /> Cần làm hôm nay ({todayOpenTasks.length})</span><ChevronRight className="h-4 w-4 text-indigo-500" /></Link><ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">{todayOpenTasks.length ? todayOpenTasks.slice(0, 3).map(task => <li key={task.id} className="truncate">{task.title}</li>) : <li>Không có việc cần làm hôm nay.</li>}</ul></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><Link to="/tasks?filter=overdue" className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-900 dark:text-white"><span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-500" /> Quá hạn ({overdueTasks.length})</span><ChevronRight className="h-4 w-4 text-indigo-500" /></Link><ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">{overdueTasks.length ? overdueTasks.slice(0, 3).map(task => <li key={task.id} className="truncate">{task.title}</li>) : <li>Không có việc quá hạn.</li>}</ul></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><Link to="/calendar" className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-900 dark:text-white"><span className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-indigo-500" /> Sự kiện sắp tới ({upcomingEvents.length})</span><ChevronRight className="h-4 w-4 text-indigo-500" /></Link><ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">{upcomingEvents.length ? upcomingEvents.slice(0, 3).map(({ event, day }) => <li key={event.id} className="truncate">{format(day, 'dd/MM')} · {event.title}</li>) : <li>Không có sự kiện trong 7 ngày tới.</li>}</ul></div></div></section>

      <AiActionPanel actions={['dashboard_summary', 'finance_explain']} title="Tóm tắt hôm nay & tài chính" triggerLabel="Tóm tắt hôm nay bằng AI" description="Chọn dữ liệu muốn gửi để tóm tắt hôm nay hoặc giải thích tài chính. Không tự gửi nhật ký, dữ liệu khóa hay các phạm vi chưa chọn; AI không tự sửa dữ liệu." optionLabel="Chọn phạm vi dữ liệu" secondaryLink={{ to: '/assistant', label: 'Mở trợ lý AI để tạo kế hoạch' }} options={[
        { id: 'today-tasks', label: 'Công việc hôm nay', value: `${todayTasks} việc; ${completedToday} hoàn thành. ${tasks.filter(task => task.dueDate?.split('T')[0] === today).map(task => task.title).slice(0, 10).join('; ')}`, actions: ['dashboard_summary'] },
        { id: 'today-events', label: 'Sự kiện hôm nay', value: `${todayEvents.length} sự kiện. ${todayEvents.map(event => event.title).slice(0, 10).join('; ')}`, actions: ['dashboard_summary'] },
        { id: 'overdue-tasks', label: 'Công việc quá hạn', value: `${overdueTasks.length} công việc quá hạn. ${overdueTasks.map(task => task.title).slice(0, 10).join('; ')}`, actions: ['dashboard_summary'] },
        { id: 'finance', label: `Thu/chi kỳ ${periodLabel}`, value: financeFact },
        { id: 'budgets', label: 'Ngân sách', value: budgetError && !budgets.length ? 'Dữ liệu ngân sách chưa sẵn sàng.' : budgetsWithCalculatedSpent.slice(0, 10).map(budget => `${budget.name}: ${budgetFact(budget)}`).join('; ').slice(0, 400) || 'Không có ngân sách.', actions: ['dashboard_summary'] },
        { id: 'debts', label: 'Khoản nợ quá hạn', value: `${overdueDebts.length} khoản nợ quá hạn.`, actions: ['dashboard_summary'] },
        ...(investments.length ? [{ id: 'portfolio', label: 'Đầu tư & lãi ngân hàng', value: `Hiện tại: vốn ${portfolio.capital} ₫; giá trị ${portfolio.value} ₫; lãi đã nhận ${portfolio.received} ₫; lãi ước tính chưa nhận ${portfolio.pendingAccrued} ₫; không tính vào thu/chi.`, actions: ['finance_explain' as const] }] : []),
        ...budgetsWithCalculatedSpent.slice(0, 9).map(budget => ({ id: `budget-${budget.id}`, label: `Ngân sách: ${budget.name}`, value: budgetFact(budget), actions: ['finance_explain' as const] })),
        ...savingsGoals.slice(0, 9).map(goal => ({ id: `goal-${goal.id}`, label: `Quỹ: ${goal.name}`, value: `Hiện có ${goal.current} ₫ / mục tiêu ${goal.target} ₫.`, actions: ['finance_explain' as const] })),
      ]} />

      {(overdueTasks.length > 0 || overdueDebts.length > 0 || warningBudgets.length > 0) && (
        <section aria-label="Cảnh báo" className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-800 dark:bg-red-900/20">
          <div className="mb-2 flex items-center gap-2 text-red-600 dark:text-red-400"><AlertTriangle className="h-5 w-5" aria-hidden="true" /><h2 className="font-semibold">Cảnh báo</h2></div>
          {overdueTasks.length > 0 && <p className="text-sm text-red-600 dark:text-red-400">• {overdueTasks.length} công việc quá hạn</p>}
          {overdueDebts.length > 0 && <p className="text-sm text-red-600 dark:text-red-400">• Có khoản nợ quá hạn</p>}
          {warningBudgets.map(budget => <p key={budget.id} className="text-sm text-red-600 dark:text-red-400">• Ngân sách "{budget.name}" đã sử dụng {((budget.spent / budget.limit) * 100).toFixed(0)}%</p>)}
        </section>
      )}

      <section id="finance-overview" aria-label="Tài chính & báo cáo" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="text-lg font-semibold text-gray-900 dark:text-white">Tài chính & báo cáo</h2><p className="mt-1 text-sm text-gray-600 dark:text-gray-400">Khoảng ngày: {rangeLabel} (kỳ gần nhất)</p></div>
          <div role="group" aria-label="Kỳ báo cáo" className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-gray-800">
            {DASHBOARD_PERIODS.map(item => <button key={item} type="button" aria-pressed={period === item} onClick={() => { const next = new URLSearchParams(searchParams); if (item === 'month') next.delete('period'); else next.set('period', item); setSearchParams(next, { replace: true }); }} className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors sm:px-4 ${period === item ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'}`}>{DASHBOARD_PERIOD_LABELS[item]}</button>)}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lifeos-panel p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2"><span className="text-sm font-medium text-gray-600 dark:text-gray-300">Thu – chi trong kỳ</span><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-500 dark:bg-indigo-900/40"><Wallet className="h-4 w-4" aria-hidden="true" /></span></div>
            <p className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">{financeUnavailable ? '—' : `${money(balance)} ₫`}</p>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Không có số dư đầu kỳ/tài khoản.</p>
          </div>
          <div className="lifeos-panel p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2"><span className="text-sm font-medium text-gray-600 dark:text-gray-300">Tổng thu</span><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-900/35 dark:text-emerald-400"><ArrowUpRight className="h-4 w-4" aria-hidden="true" /></span></div>
            <p className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">{financeUnavailable ? '—' : `+${money(totalIncome)} ₫`}</p>
          </div>
          <div className="lifeos-panel p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2"><span className="text-sm font-medium text-gray-600 dark:text-gray-300">Tổng chi</span><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-900/35 dark:text-rose-400"><ArrowDownRight className="h-4 w-4" aria-hidden="true" /></span></div>
            <p className="text-2xl font-bold tracking-tight text-rose-600 dark:text-rose-400">{financeUnavailable ? '—' : `${money(totalExpense)} ₫`}</p>
          </div>
          <div className="lifeos-panel p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2"><span className="text-sm font-medium text-gray-600 dark:text-gray-300">Tỷ lệ tiết kiệm</span><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-900/35 dark:text-purple-400"><Target className="h-4 w-4" aria-hidden="true" /></span></div>
            <p className={`text-2xl font-bold tracking-tight ${savingsRate >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{financeUnavailable ? '—' : `${savingsRate.toFixed(1)}%`}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section aria-label="Luồng tiền" className="lifeos-panel min-w-0 p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-gray-900 dark:text-white">Luồng tiền</h3><div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400"><span>{period === 'week' ? 'Theo ngày' : period === 'month' ? 'Theo tuần' : 'Theo tháng'}</span><span className="inline-flex items-center gap-1"><i aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />Thu</span><span className="inline-flex items-center gap-1"><i aria-hidden="true" className="h-2 w-2 rounded-full bg-red-500" />Chi</span></div></div>
            {cashFlowData.some(day => day.income || day.expense) ? <ResponsiveContainer width="100%" height={250}>
              <BarChart data={cashFlowData}>
                <CartesianGrid strokeDasharray="3 3" stroke={theme === 'dark' ? '#374151' : '#e5e7eb'} />
                <XAxis dataKey="date" stroke={theme === 'dark' ? '#9ca3af' : '#4b5563'} tick={{ fontSize: 11 }} minTickGap={16} />
                <YAxis stroke={theme === 'dark' ? '#9ca3af' : '#4b5563'} width={54} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#1f2937' : '#fff', color: theme === 'dark' ? '#fff' : '#000' }} />
                <Bar dataKey="income" fill="#22c55e" name="Thu" isAnimationActive={false} />
                <Bar dataKey="expense" fill="#ef4444" name="Chi" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer> : <div className="flex h-[250px] flex-col items-center justify-center gap-2 text-center text-sm text-gray-500 dark:text-gray-400"><BarChart3 className="h-8 w-8 text-indigo-400" aria-hidden="true" /><p>{financeUnavailable ? 'Dữ liệu tài chính chưa sẵn sàng.' : 'Chưa có giao dịch trong kỳ đã chọn.'}</p></div>}
          </section>
          <section aria-label="Chi tiêu theo danh mục" className="lifeos-panel min-w-0 p-4 sm:p-5">
            <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">Chi tiêu theo danh mục</h3>
            {pieData.length > 0 ? <>
              <ResponsiveContainer width="100%" height={210}>
                <PieChart>
                  <Pie data={pieData} cx="50%" cy="50%" outerRadius={80} dataKey="value" isAnimationActive={false}>
                    {pieData.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#1f2937' : '#fff', color: theme === 'dark' ? '#fff' : '#000' }} />
                </PieChart>
              </ResponsiveContainer>
              <ul aria-label="Danh mục chi tiêu" className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs text-gray-600 dark:text-gray-300">{pieData.map(entry => <li key={entry.name} className="flex min-w-0 items-center justify-between gap-2" title={`${entry.name}: ${money(entry.value)} ₫`}><span className="flex min-w-0 items-center gap-1.5"><i aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} /><span className="truncate">{entry.name}</span></span><span className="shrink-0 font-medium">{totalExpense > 0 ? (entry.value / totalExpense * 100).toFixed(0) : '0'}%</span></li>)}</ul>
              {pieData.length === 6 && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Hiển thị tối đa 6 danh mục lớn nhất.</p>}
            </> : <div className="flex h-[250px] flex-col items-center justify-center gap-2 text-center text-sm text-gray-500 dark:text-gray-400"><Wallet className="h-8 w-8 text-indigo-400" aria-hidden="true" /><p>{financeUnavailable ? 'Dữ liệu tài chính chưa sẵn sàng.' : 'Chưa có chi tiêu trong kỳ đã chọn.'}</p></div>}
          </section>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section aria-label="Trạng thái ngân sách" className="lifeos-panel p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-gray-900 dark:text-white">Trạng thái ngân sách</h2><Link to="/budgets" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Mở Ngân sách <ChevronRight className="h-4 w-4" aria-hidden="true" /></Link></div>
          <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">Chu kỳ hiện tại của từng ngân sách, không phụ thuộc kỳ báo cáo.</p>
          {loadingBudgets ? <p role="status" className="text-sm text-gray-500 dark:text-gray-400">Đang tải ngân sách…</p> : budgets.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">{budgetError ? 'Không thể hiển thị ngân sách.' : 'Chưa có ngân sách.'}</p> : <div className="space-y-4">{budgetsWithCalculatedSpent.map(budget => {
            const percent = percentage(budget.spent, budget.limit);
            const color = percent >= 100 ? '#ef4444' : percent >= 80 ? '#eab308' : '#22c55e';
            return <div key={budget.id}><div className="mb-1 flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm"><span className="font-medium text-gray-900 dark:text-white">{budget.name}</span><span className="text-gray-600 dark:text-gray-300">{financeUnavailable ? '—' : `${money(budget.spent)} / ${money(budget.limit)} ₫`}</span></div><div role="progressbar" aria-label={`Ngân sách: ${budget.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={financeUnavailable ? undefined : Math.round(percent)} className="h-3 w-full rounded-full bg-gray-200 dark:bg-gray-700"><div className="h-3 rounded-full transition-all" style={{ width: `${financeUnavailable ? 0 : percent}%`, backgroundColor: color }} /></div><p className="mt-1 text-right text-xs" style={{ color }}>{financeUnavailable ? '—' : `${percent.toFixed(0)}%`}</p></div>;
          })}</div>}
        </section>
        <section aria-label="Quỹ mục tiêu tiết kiệm" className="lifeos-panel p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-gray-900 dark:text-white">Quỹ mục tiêu tiết kiệm</h2><Link to={SAVINGS_TAB_PATH} className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Mở Quỹ tiết kiệm <ChevronRight className="h-4 w-4" aria-hidden="true" /></Link></div>
          <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">Số dư hiện tại của từng quỹ, không phụ thuộc kỳ báo cáo.</p>
          {loadingGoals ? <p role="status" className="text-sm text-gray-500 dark:text-gray-400">Đang tải quỹ tiết kiệm…</p> : savingsGoals.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">{goalsError ? 'Không thể hiển thị quỹ tiết kiệm.' : 'Chưa có quỹ tiết kiệm.'}</p> : <div className="space-y-4">{savingsGoals.map(goal => {
            const percent = percentage(goal.current, goal.target);
            return <div key={goal.id}><div className="mb-1 flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm"><span className="font-medium text-gray-900 dark:text-white"><span aria-hidden="true">{goal.icon}</span> {goal.name}</span><span className="text-gray-600 dark:text-gray-300">{money(goal.current)} / {money(goal.target)} ₫</span></div><div role="progressbar" aria-label={`Quỹ: ${goal.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} className="h-3 w-full rounded-full bg-gray-200 dark:bg-gray-700"><div className="h-3 rounded-full transition-all" style={{ width: `${percent}%`, backgroundColor: goal.color || '#6366f1' }} /></div><p className="mt-1 text-right text-xs text-indigo-600 dark:text-indigo-400">{percent.toFixed(0)}%</p></div>;
          })}</div>}
        </section>
      </div>

      <section aria-label="Đầu tư và lãi ngân hàng" className="lifeos-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold text-gray-900 dark:text-white">Đầu tư & lãi ngân hàng</h2><p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Giá trị hiện tại, không phụ thuộc kỳ báo cáo và không cộng vào thu/chi.</p></div><Link to={INVESTMENTS_TAB_PATH} className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Mở Đầu tư <ChevronRight className="h-4 w-4" aria-hidden="true" /></Link></div>
        {loadingInvestments ? <p role="status" className="mt-4 text-sm text-gray-500 dark:text-gray-400">Đang tải danh mục đầu tư…</p> : investments.length === 0 ? <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">{investmentError ? 'Không thể hiển thị danh mục đầu tư.' : 'Chưa có tài sản đầu tư.'}</p> : <div className="mt-4 grid grid-cols-2 gap-3 text-sm lg:grid-cols-4"><div><p className="text-gray-500 dark:text-gray-400">Vốn đầu tư</p><p className="font-semibold text-gray-900 dark:text-white">{money(portfolio.capital)} ₫</p></div><div><p className="text-gray-500 dark:text-gray-400">Giá trị hiện tại</p><p className="font-semibold text-gray-900 dark:text-white">{money(portfolio.value)} ₫</p></div><div><p className="text-gray-500 dark:text-gray-400">Lãi đã nhận</p><p className="font-semibold text-emerald-600 dark:text-emerald-400">{money(portfolio.received)} ₫</p></div><div><p className="text-gray-500 dark:text-gray-400">Lãi ước tính chưa nhận</p><p className="font-semibold text-indigo-600 dark:text-indigo-400">{money(portfolio.pendingAccrued)} ₫</p></div></div>}
      </section>
    </div>
  );
}
