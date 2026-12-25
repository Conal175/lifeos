import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, LineChart as LineChartIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import { DataFeedback } from '../components/DataFeedback';
import {
  REPORTS_PERIODS, REPORTS_PERIOD_LABELS, moneyShort, previousReportsRange, reportsExpenseByCategory, reportsFlowSeries,
  reportsHabitCompletion, reportsMoodSeries, reportsRange, reportsSummary, reportsTopExpenses, type ReportsPeriod,
} from '../lib/reports';
import type { Habit, Journal, Transaction } from '../types';

const categoryColors = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308'];
const money = (value: number) => `${value.toLocaleString('vi-VN')} ₫`;
const tooltipStyle = (theme: 'light' | 'dark') => ({ backgroundColor: theme === 'dark' ? '#1f2937' : '#fff', color: theme === 'dark' ? '#fff' : '#000' });

function SummaryCard({ label, value, sub, subColor }: { label: string; value: string; sub: string; subColor?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800">
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1 truncate text-xl font-bold text-slate-900 dark:text-white" title={value}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs" style={{ color: subColor || 'rgb(100 116 139)' }} title={sub}>{sub}</div>}
    </div>
  );
}

function ChartCard({ title, children, ariaLabel }: { title: string; children: React.ReactNode; ariaLabel: string }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800" aria-label={ariaLabel}>
      <h2 className="mb-2 text-base font-bold text-slate-900 dark:text-white">{title}</h2>
      {children}
    </section>
  );
}

const emptyHint = (text: string, icon: React.ReactNode) => (
  <div className="flex h-[210px] flex-col items-center justify-center gap-2 text-center text-sm text-slate-500 dark:text-slate-400">{icon}<p>{text}</p></div>
);

export function Reports() {
  const { theme } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawPeriod = searchParams.get('period');
  const period: ReportsPeriod = rawPeriod === 'last_month' || rawPeriod === '90d' ? rawPeriod : 'month';

  const transactionsQ = useTableData<Transaction>('transactions');
  const journalQ = useTableData<Journal>('journal');
  const habitsQ = useTableData<Habit>('habits');

  const range = useMemo(() => reportsRange(period), [period]);
  const prevRange = useMemo(() => previousReportsRange(period, range), [period, range]);
  const transactions = transactionsQ.data ?? [];
  const journal = journalQ.data ?? [];
  const habits = habitsQ.data ?? [];

  const summary = useMemo(() => reportsSummary(transactions, range, prevRange), [transactions, range, prevRange]);
  const flowSeries = useMemo(() => reportsFlowSeries(transactions, range), [transactions, range]);
  const categories = useMemo(() => reportsExpenseByCategory(transactions, range), [transactions, range]);
  const moodSeries = useMemo(() => reportsMoodSeries(journal, range), [journal, range]);
  const habitCompletion = useMemo(() => reportsHabitCompletion(habits, range), [habits, range]);
  const topExpenses = useMemo(() => reportsTopExpenses(transactions, range), [transactions, range]);

  const loading = transactionsQ.isLoading || journalQ.isLoading || habitsQ.isLoading;
  const loadError = transactionsQ.error || journalQ.error || habitsQ.error;
  const retryLoad = () => { void transactionsQ.refetch(); void journalQ.refetch(); void habitsQ.refetch(); };

  if (loading) {
    return <div className="flex min-h-64 items-center justify-center p-6 text-sm text-slate-500 dark:text-slate-400">Đang tải báo cáo…</div>;
  }

  const delta = summary.expenseDeltaPct;
  const hasFinance = summary.income > 0 || summary.expense > 0;
  const deltaSub = delta === null ? 'Không có kỳ trước để so sánh' : `So với kỳ trước ${delta > 0 ? '+' : ''}${delta}%`;
  const deltaColor = delta === null ? undefined : delta > 0 ? '#ef4444' : '#22c55e';

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">📊 Báo cáo</h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500 dark:text-slate-400">Tổng hợp tài chính, tâm trạng và thói quen theo kỳ — thu nợ tính vào Thu, trả nợ tính vào Chi.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Chọn kỳ báo cáo">
          {REPORTS_PERIODS.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={period === item}
              onClick={() => { const next = new URLSearchParams(searchParams); if (item === 'month') next.delete('period'); else next.set('period', item); setSearchParams(next, { replace: true }); }}
              className={`rounded-xl px-3 py-2 text-sm font-medium transition-colors ${period === item ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'}`}
            >
              {REPORTS_PERIOD_LABELS[item]}
            </button>
          ))}
        </div>
      </header>

      <DataFeedback error={loadError} onRetry={retryLoad} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Tổng quan kỳ">
        <SummaryCard label="Tổng thu" value={money(summary.income)} sub="Thu nhập + thu nợ trong kỳ" />
        <SummaryCard label="Tổng chi" value={money(summary.expense)} sub={deltaSub} subColor={deltaColor} />
        <SummaryCard label="Ròng (Thu − Chi)" value={money(summary.net)} sub={`Tỷ lệ tiết kiệm ${summary.savingsRate}%`} />
        <SummaryCard label="Nhật ký & thói quen" value={`${moodSeries.length} bài · ${habitCompletion.length} thói quen`} sub={`Kỳ ${range.start} → ${range.end}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Thu – Chi theo thời gian" ariaLabel="Biểu đồ thu chi">
          {flowSeries.some((point) => point.income || point.expense) ? (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={flowSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke={theme === 'dark' ? '#374151' : '#e5e7eb'} />
                <XAxis dataKey="label" stroke={theme === 'dark' ? '#9ca3af' : '#4b5563'} tick={{ fontSize: 11 }} minTickGap={16} />
                <YAxis stroke={theme === 'dark' ? '#9ca3af' : '#4b5563'} width={54} tick={{ fontSize: 11 }} tickFormatter={moneyShort} />
                <Tooltip contentStyle={tooltipStyle(theme)} formatter={(value) => money(Number(value))} />
                <Bar dataKey="income" fill="#22c55e" name="Thu" isAnimationActive={false} />
                <Bar dataKey="expense" fill="#ef4444" name="Chi" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          ) : emptyHint('Chưa có giao dịch trong kỳ đã chọn.', <BarChart3 className="h-8 w-8 text-indigo-400" aria-hidden="true" />)}
        </ChartCard>

        <ChartCard title="Chi theo danh mục" ariaLabel="Biểu đồ chi theo danh mục">
          {categories.length > 0 ? (
            <div className="flex flex-col items-center gap-3 sm:flex-row">
              <ResponsiveContainer width="100%" height={210} className="sm:max-w-[55%]">
                <PieChart>
                  <Pie data={categories} cx="50%" cy="50%" outerRadius={80} dataKey="value" isAnimationActive={false}>
                    {categories.map((entry, index) => <Cell key={entry.name} fill={categoryColors[index % categoryColors.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle(theme)} formatter={(value) => money(Number(value))} />
                </PieChart>
              </ResponsiveContainer>
              <ul className="w-full space-y-1 text-sm sm:max-w-[45%]">
                {categories.map((entry, index) => (
                  <li key={entry.name} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: categoryColors[index % categoryColors.length] }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-200" title={entry.name}>{entry.name}</span>
                    <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{entry.pct}%</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : emptyHint('Chưa có chi tiêu nào để phân loại.', <BarChart3 className="h-8 w-8 text-indigo-400" aria-hidden="true" />)}
        </ChartCard>

        <ChartCard title="Tâm trạng theo ngày" ariaLabel="Biểu đồ tâm trạng">
          {moodSeries.length > 0 ? (
            <ResponsiveContainer width="100%" height={210}>
              <LineChart data={moodSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke={theme === 'dark' ? '#374151' : '#e5e7eb'} />
                <XAxis dataKey="label" stroke={theme === 'dark' ? '#9ca3af' : '#4b5563'} tick={{ fontSize: 11 }} minTickGap={16} />
                <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} stroke={theme === 'dark' ? '#9ca3af' : '#4b5563'} width={30} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle(theme)} formatter={(value) => `${value}/5`} />
                <Line type="monotone" dataKey="mood" stroke="#8b5cf6" strokeWidth={2} dot={{ r: 3 }} name="Tâm trạng" isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : emptyHint('Chưa có bài nhật ký nào được chấm tâm trạng trong kỳ.', <LineChartIcon className="h-8 w-8 text-violet-400" aria-hidden="true" />)}
        </ChartCard>

        <ChartCard title="Thói quen trong kỳ" ariaLabel="Tiến độ thói quen">
          {habitCompletion.length > 0 ? (
            <ul className="space-y-3">
              {habitCompletion.map((habit) => (
                <li key={habit.name}>
                  <div className="mb-1 flex flex-wrap justify-between gap-x-3 text-sm">
                    <span className="font-medium text-slate-900 dark:text-white" title={habit.name}>{habit.name}</span>
                    <span className="text-slate-500 dark:text-slate-400">{habit.days}/{habit.totalDays} ngày · {habit.pct}%</span>
                  </div>
                  <div role="progressbar" aria-label={`Thói quen: ${habit.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={habit.pct} className="h-3 w-full rounded-full bg-slate-200 dark:bg-slate-700">
                    <div className="h-3 rounded-full bg-emerald-500 transition-all" style={{ width: `${habit.pct}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : emptyHint('Chưa có thói quen nào được theo dõi trong kỳ.', <BarChart3 className="h-8 w-8 text-emerald-400" aria-hidden="true" />)}
        </ChartCard>
      </div>

      {topExpenses.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800" aria-label="Chi tiêu lớn nhất">
          <h2 className="mb-2 text-base font-bold text-slate-900 dark:text-white">Chi tiêu lớn nhất trong kỳ</h2>
          <ol className="space-y-1.5 text-sm">
            {topExpenses.map((expense, index) => (
              <li key={`${expense.date}-${index}`} className="flex items-baseline gap-2">
                <span className="w-5 shrink-0 text-xs font-semibold text-slate-400">#{index + 1}</span>
                <span className="shrink-0 rounded-lg bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500 dark:bg-slate-700 dark:text-slate-300">{expense.date.slice(8, 10)}/{expense.date.slice(5, 7)}</span>
                <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-200">{expense.category}</span>
                <span className="shrink-0 font-semibold text-rose-600 dark:text-rose-400">{money(expense.amount)}</span>
              </li>
            ))}
          </ol>
          {!hasFinance && <p className="mt-2 text-xs text-slate-400">Kỳ này chưa có dòng tiền nào.</p>}
        </section>
      )}
    </div>
  );
}
