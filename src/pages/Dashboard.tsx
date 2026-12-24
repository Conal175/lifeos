import { useState, useEffect, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { Link } from 'react-router-dom';
import { useTableData } from '../hooks/useData';
import { Transaction, Task, SavingsGoal, Event, Debt, Investment, Budget } from '../types';
import { Wallet, ArrowUpRight, ArrowDownRight, Target, AlertTriangle, ChevronRight, Hand, User, BarChart3, CalendarDays, ListChecks, Plus } from 'lucide-react';
import { PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { format, eachDayOfInterval } from 'date-fns';
import { vi } from 'date-fns/locale';
import { getLocalDateString, getDaysAgo, getDaysFromNow, isDateOverdue, parseToLocalDateString, todayDate, calendarDate } from '../utils/date';
import { getBudgetSpent, summarizeTransactions } from '../utils/finance';
import { summarizeInvestments } from '../../shared/investments';
import { INVESTMENTS_TAB_PATH } from '../utils/savings-navigation';
import { DataFeedback } from '../components/DataFeedback';
import { eventTime, getEventOccurrence } from '../utils/calendar';
import { AiActionPanel } from '../components/AiActionPanel';

const avatars = ['👤', '👨', '👩', '🧑', '👨‍💼', '👩‍💼'];
const categoryColors = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308'];

export function Dashboard() {
  const { user, theme } = useApp(); 
  
  const { data: transactions = [], isLoading: loadingTx, error: transactionError, refetch: retryTransactions } = useTableData<Transaction>('transactions', 'date', 60);
  const { data: tasks = [], isLoading: loadingTasks, error: taskError, refetch: retryTasks } = useTableData<Task>('tasks');
  const { error: goalsError, refetch: retryGoals } = useTableData<SavingsGoal>('savings_goals');
  const { data: events = [], error: eventError, refetch: retryEvents } = useTableData<Event>('events');
  const { data: debts = [], error: debtError, refetch: retryDebts } = useTableData<Debt>('debts');
  const { data: investments = [], error: investmentError, refetch: retryInvestments } = useTableData<Investment>('investments');
  const portfolio = summarizeInvestments(investments);
  const { data: budgets = [], error: budgetError, refetch: retryBudgets } = useTableData<Budget>('budgets');

  const budgetsWithCalculatedSpent = useMemo(() => budgets.map(budget => ({ ...budget, spent: getBudgetSpent(budget, transactions).spent })), [budgets, transactions]);

  const [todayTasks, setTodayTasks] = useState(0);
  const [completedToday, setCompletedToday] = useState(0);

  useEffect(() => {
    const today = getLocalDateString();
    const todayTasksCount = tasks.filter(t => t.dueDate && t.dueDate.split('T')[0] === today).length;
    const completedTodayCount = tasks.filter(t => t.completedAt && parseToLocalDateString(t.completedAt) === today).length;
    setTodayTasks(todayTasksCount);
    setCompletedToday(completedTodayCount);
  }, [tasks]);

  if (loadingTx || loadingTasks) return <div className="p-6 flex justify-center items-center h-64"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>;

  const { income: totalIncome, expense: totalExpense, net: balance, savingsRate } = summarizeTransactions(transactions);
  const financeUnavailable = Boolean(transactionError && transactions.length === 0);

  const last7Days = eachDayOfInterval({ start: getDaysAgo(6), end: todayDate() });
  const cashFlowData = last7Days.map(day => {
    const dateStr = format(day, 'yyyy-MM-dd');
    const dayIncome = transactions.filter(t => t.type === 'income' && t.date && t.date.startsWith(dateStr)).reduce((sum, t) => sum + (t.amount || 0), 0);
    const dayExpense = transactions.filter(t => t.type === 'expense' && t.date && t.date.startsWith(dateStr)).reduce((sum, t) => sum + (t.amount || 0), 0);
    return { date: format(day, 'dd/MM', { locale: vi }), income: dayIncome, expense: dayExpense };
  });

  const expenseByCategory = transactions.filter(t => t.type === 'expense').reduce((acc, t) => {
    acc[t.category] = (acc[t.category] || 0) + (t.amount || 0);
    return acc;
  }, {} as Record<string, number>);

  const pieData = Object.entries(expenseByCategory).sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([name, value], index) => ({ name, value, color: categoryColors[index % categoryColors.length] }));

  const todayEvents = events.filter(e => getEventOccurrence(e, getLocalDateString()));
  const todayOpenTasks = tasks.filter(task => task.dueDate?.split('T')[0] === getLocalDateString() && !task.completed && task.status !== 'done');
  const overdueTasks = tasks.filter(t => !t.completed && t.status !== 'done' && isDateOverdue(t.dueDate));
  const upcomingEvents = Array.from({ length: 7 }, (_, index) => getDaysFromNow(index)).flatMap(day => events.filter(event => getEventOccurrence(event, day)).map(event => ({ event, day }))).filter((item, index, items) => items.findIndex(other => other.event.id === item.event.id) === index).sort((a, b) => calendarDate(a.day).localeCompare(calendarDate(b.day)) || eventTime(a.event.startDate, '08:00').localeCompare(eventTime(b.event.startDate, '08:00')));
  const taskCompletionToday = todayTasks > 0 ? (completedToday / todayTasks) * 100 : 0;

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

      <AiActionPanel actions={['dashboard_summary']} title="Tóm tắt hôm nay" triggerLabel="Tóm tắt hôm nay bằng AI" description="Chọn phạm vi dữ liệu muốn gửi. Không tự gửi nhật ký, dữ liệu khóa hoặc các phạm vi chưa chọn." optionLabel="Chọn phạm vi dữ liệu" secondaryLink={{ to: '/assistant', label: 'Mở trợ lý AI để tạo kế hoạch' }} options={[{ id: 'today-tasks', label: 'Công việc hôm nay', value: `${todayTasks} việc; ${completedToday} hoàn thành. ${tasks.filter(task => task.dueDate?.split('T')[0] === getLocalDateString()).map(task => task.title).slice(0, 10).join('; ')}` }, { id: 'today-events', label: 'Sự kiện hôm nay', value: `${todayEvents.length} sự kiện. ${todayEvents.map(event => event.title).slice(0, 10).join('; ')}` }, { id: 'overdue-tasks', label: 'Công việc quá hạn', value: `${overdueTasks.length} công việc quá hạn. ${overdueTasks.map(task => task.title).slice(0, 10).join('; ')}` }, { id: 'finance', label: 'Thu/chi 60 ngày', value: `Thu ${totalIncome} ₫; chi ${totalExpense} ₫; chênh lệch ${balance} ₫.` }, { id: 'budgets', label: 'Ngân sách', value: budgetsWithCalculatedSpent.slice(0, 10).map(budget => `${budget.name}: ${budget.spent}/${budget.limit} ₫`).join('; ') || 'Không có ngân sách.' }, { id: 'debts', label: 'Khoản nợ quá hạn', value: `${debts.filter(debt => !debt.completed && isDateOverdue(debt.dueDate)).length} khoản nợ quá hạn.` }]} />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="lifeos-panel p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2"><span className="text-sm font-medium text-gray-600 dark:text-gray-300">Thu – chi trong kỳ</span><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-500 dark:bg-indigo-900/40"><Wallet className="h-4 w-4" /></span></div>
          <p className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">{financeUnavailable ? '—' : `${balance.toLocaleString('vi-VN')} ₫`}</p>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">60 ngày; không có số dư đầu kỳ/tài khoản.</p>
        </div>
        <div className="lifeos-panel p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2"><span className="text-sm font-medium text-gray-600 dark:text-gray-300">Tổng thu</span><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-900/35 dark:text-emerald-400"><ArrowUpRight className="h-4 w-4" /></span></div>
          <p className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">{financeUnavailable ? '—' : `+${totalIncome.toLocaleString('vi-VN')} ₫`}</p>
        </div>
        <div className="lifeos-panel p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2"><span className="text-sm font-medium text-gray-600 dark:text-gray-300">Tổng chi</span><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-900/35 dark:text-rose-400"><ArrowDownRight className="h-4 w-4" /></span></div>
          <p className="text-2xl font-bold tracking-tight text-rose-600 dark:text-rose-400">{financeUnavailable ? '—' : `${totalExpense.toLocaleString('vi-VN')} ₫`}</p>
        </div>
        <div className="lifeos-panel p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2"><span className="text-sm font-medium text-gray-600 dark:text-gray-300">% Tiết kiệm</span><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-900/35 dark:text-purple-400"><Target className="h-4 w-4" /></span></div>
          <p className={`text-2xl font-bold tracking-tight ${savingsRate >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{financeUnavailable ? '—' : `${savingsRate.toFixed(1)}%`}</p>
        </div>
      </div>

      {investments.length > 0 && <section aria-label="Tóm tắt đầu tư" className="lifeos-panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5"><div><h2 className="font-semibold text-slate-900 dark:text-white">Đầu tư & lãi ngân hàng</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Giá trị {portfolio.value.toLocaleString('vi-VN')} ₫ · Lãi đã nhận {portfolio.received.toLocaleString('vi-VN')} ₫ · Lãi ước tính chưa nhận {portfolio.pendingAccrued.toLocaleString('vi-VN')} ₫</p></div><Link to={INVESTMENTS_TAB_PATH} className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Mở Đầu tư <ChevronRight className="h-4 w-4" /></Link></section>}

      {/* ÁP DỤNG MẢNG CÓ TÍNH TOÁN ĐỂ HIỂN THỊ CẢNH BÁO */}
      {(overdueTasks.length > 0 || debts.some(d => !d.completed && isDateOverdue(d.dueDate)) || budgetsWithCalculatedSpent.some(b => b.limit > 0 && (b.spent / b.limit) >= 0.8)) && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-4">
          <div className="flex items-center gap-2 text-red-600 dark:text-red-400 mb-2"><AlertTriangle className="w-5 h-5" /><h3 className="font-semibold">Cảnh báo</h3></div>
          {overdueTasks.length > 0 && <p className="text-sm text-red-600 dark:text-red-400">• {overdueTasks.length} công việc quá hạn</p>}
          {debts.filter(d => !d.completed && isDateOverdue(d.dueDate)).length > 0 && <p className="text-sm text-red-600 dark:text-red-400">• Có khoản nợ quá hạn</p>}
          {budgetsWithCalculatedSpent.filter(b => b.limit > 0 && (b.spent / b.limit) >= 0.8).map(b => <p key={b.id} className="text-sm text-red-600 dark:text-red-400">• Ngân sách "{b.name}" đã sử dụng {((b.spent / b.limit) * 100).toFixed(0)}%</p>)}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="lifeos-panel p-4 sm:p-5">
          <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">Luồng tiền (7 ngày)</h3>
          {cashFlowData.some(day => day.income || day.expense) ? <ResponsiveContainer width="100%" height={250}>
            <BarChart data={cashFlowData}>
              <CartesianGrid strokeDasharray="3 3" stroke={theme === 'dark' ? '#374151' : '#e5e7eb'} />
              <XAxis dataKey="date" stroke={theme === 'dark' ? '#9ca3af' : '#4b5563'} />
              <YAxis stroke={theme === 'dark' ? '#9ca3af' : '#4b5563'} />
              <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#1f2937' : '#fff', color: theme === 'dark' ? '#fff' : '#000' }} />
              <Bar dataKey="income" fill="#22c55e" name="Thu" />
              <Bar dataKey="expense" fill="#ef4444" name="Chi" />
            </BarChart>
          </ResponsiveContainer> : <div className="flex h-[250px] flex-col items-center justify-center gap-2 text-center text-sm text-gray-500 dark:text-gray-400"><BarChart3 className="h-8 w-8 text-indigo-400" aria-hidden="true" /><p>{financeUnavailable ? 'Dữ liệu tài chính chưa sẵn sàng.' : 'Chưa có giao dịch trong 7 ngày gần nhất.'}</p></div>}
        </div>
        <div className="lifeos-panel p-4 sm:p-5">
          <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">Chi tiêu theo danh mục</h3>
          {pieData.length > 0 ? <ResponsiveContainer width="100%" height={250}>
            <PieChart>
              <Pie data={pieData} cx="50%" cy="50%" outerRadius={80} dataKey="value" label={({ name, percent }) => `${name} ${((percent || 0) * 100).toFixed(0)}%`}>
                {pieData.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
              </Pie>
              <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#1f2937' : '#fff', color: theme === 'dark' ? '#fff' : '#000' }} />
            </PieChart>
          </ResponsiveContainer> : <div className="flex h-[250px] flex-col items-center justify-center gap-2 text-center text-sm text-gray-500 dark:text-gray-400"><Wallet className="h-8 w-8 text-indigo-400" aria-hidden="true" /><p>{financeUnavailable ? 'Dữ liệu tài chính chưa sẵn sàng.' : 'Chưa có chi tiêu trong 60 ngày gần nhất.'}</p></div>}
        </div>
      </div>
    </div>
  );
}
