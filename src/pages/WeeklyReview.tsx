import { useMemo, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { ChevronLeft, ChevronRight, RefreshCw, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import { sendAiMessage } from '../lib/ai';
import { normalizeAiPreferences } from '../../shared/ai-settings';
import { DataFeedback } from '../components/DataFeedback';
import { getErrorMessage } from '../utils/errors';
import {
  computeWeeklyStats, formatWeekLabel, hasAnyActivity, upcomingEvents, weekRangeFor, weeksBetween, weeklyDigestPrompt,
} from '../lib/weekly';
import type { Activity, Event, Habit, Journal, Task, Transaction, WeeklyReview } from '../types';

const markdownComponents: Components = {
  p: ({ children }) => <p className="my-1 first:mt-0 last:mb-0">{children}</p>,
  h1: ({ children }) => <p className="mt-2 mb-1 text-base font-semibold first:mt-0">{children}</p>,
  h2: ({ children }) => <p className="mt-2 mb-1 text-sm font-semibold first:mt-0">{children}</p>,
  h3: ({ children }) => <p className="mt-1.5 mb-1 font-semibold first:mt-0">{children}</p>,
  ul: ({ children }) => <ul className="my-1 list-disc space-y-0.5 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-1 list-decimal space-y-0.5 pl-5">{children}</ol>,
  li: ({ children }) => <li className="marker:text-slate-400">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  code: ({ className, children }) => <code className={className || 'rounded bg-slate-200 px-1 py-0.5 text-xs dark:bg-slate-600'}>{children}</code>,
  pre: ({ children }) => <pre className="my-1 overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-xs text-slate-100">{children}</pre>,
};

const money = (value: number) => `${value.toLocaleString('vi-VN')} ₫`;

function StatCard({ icon, label, value, sub }: { icon: string; label: string; value: string; sub: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800">
      <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400"><span aria-hidden>{icon}</span>{label}</div>
      <div className="mt-1 truncate text-xl font-bold text-slate-900 dark:text-white" title={value}>{value}</div>
      <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400" title={sub}>{sub}</div>
    </div>
  );
}

export function WeeklyReview() {
  const { user } = useApp();
  const [offset, setOffset] = useState(0);
  const [localDigest, setLocalDigest] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const tasksQ = useTableData<Task>('tasks');
  const transactionsQ = useTableData<Transaction>('transactions');
  const journalQ = useTableData<Journal>('journal');
  const habitsQ = useTableData<Habit>('habits');
  const activitiesQ = useTableData<Activity>('activities');
  const eventsQ = useTableData<Event>('events');
  const reviewsQ = useTableData<WeeklyReview>('weekly_reviews');

  const range = weekRangeFor(new Date(), offset);
  const input = { tasks: tasksQ.data ?? [], transactions: transactionsQ.data ?? [], journal: journalQ.data ?? [], habits: habitsQ.data ?? [], activities: activitiesQ.data ?? [], events: eventsQ.data ?? [] };
  const stats = useMemo(
    () => computeWeeklyStats(input, range, new Date()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasksQ.data, transactionsQ.data, journalQ.data, habitsQ.data, activitiesQ.data, eventsQ.data, range.start],
  );

  const saved = (reviewsQ.data ?? []).find((review) => review.weekStart === range.start);
  const digest = localDigest || saved?.digest || '';
  const queries = [tasksQ, transactionsQ, journalQ, habitsQ, activitiesQ, eventsQ, reviewsQ];
  const loading = queries.some((query) => query.isLoading);
  const loadError = queries.map((query) => query.error).find(Boolean);
  const retryLoad = () => { for (const query of queries) void query.refetch(); };

  const today = new Date();
  const anchorStart = weekRangeFor(today, 0).start;
  const upcoming = offset === 0 ? upcomingEvents(eventsQ.data ?? [], today) : [];
  const active = hasAnyActivity(stats);
  const normalized = user?.settings?.ai ? normalizeAiPreferences(user.settings.ai) : undefined;
  const preferences = normalized || undefined;

  const reviewChips = (reviewsQ.data ?? [])
    .filter((review) => review.weekStart !== range.start)
    .sort((left, right) => right.weekStart.localeCompare(left.weekStart))
    .slice(0, 8);

  const changeWeek = (delta: number) => {
    setOffset((current) => Math.min(0, Math.max(-52, current + delta)));
    setLocalDigest('');
    setAiError('');
  };

  const generate = async () => {
    setAiLoading(true);
    setAiError('');
    try {
      const reply = await sendAiMessage([{ role: 'user', content: weeklyDigestPrompt(stats, range) }], preferences, { operations: false });
      const payload = { stats, digest: reply };
      if (saved) await reviewsQ.updateRecord({ id: saved.id, data: { ...payload, updatedAt: new Date().toISOString() } });
      else await reviewsQ.addRecord({ weekStart: range.start, weekEnd: range.end, ...payload });
      setLocalDigest(reply);
    } catch (error) {
      setAiError(getErrorMessage(error));
    } finally {
      setAiLoading(false);
    }
  };

  if (loading) {
    return <div className="flex min-h-64 items-center justify-center p-6 text-sm text-slate-500 dark:text-slate-400">Đang tải dữ liệu tuần…</div>;
  }

  const delta = stats.expenseDeltaPct;
  const deltaLabel = delta === null ? 'không có tuần trước' : `so với tuần trước ${delta > 0 ? '+' : ''}${delta}%`;

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">🗓️ Đánh giá tuần</h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500 dark:text-slate-400">Nhìn lại một tuần và để AI tổng kết — chỉ số liệu tổng hợp được gửi đi, không nội dung riêng tư.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-label="Tuần trước" onClick={() => changeWeek(-1)} className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"><ChevronLeft className="h-4 w-4" /></button>
          <span className="min-w-40 text-center text-sm font-semibold text-slate-800 dark:text-slate-100">{formatWeekLabel(range)}</span>
          <button type="button" aria-label="Tuần sau" onClick={() => changeWeek(1)} disabled={offset >= 0} className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"><ChevronRight className="h-4 w-4" /></button>
          {offset !== 0 && <button type="button" onClick={() => changeWeek(-offset)} className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Về tuần này</button>}
        </div>
      </header>

      <DataFeedback error={loadError} mutationError={reviewsQ.mutationError} onRetry={retryLoad} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6" aria-label="Số liệu tuần">
        <StatCard icon="✅" label="Việc hoàn thành" value={String(stats.tasksDone)} sub={`Tạo mới ${stats.tasksCreated} · Quá hạn ${stats.tasksOverdue}`} />
        <StatCard icon="💸" label="Chi tiêu tuần" value={money(stats.expense)} sub={`Thu ${money(stats.income)} · ${deltaLabel}`} />
        <StatCard icon="💵" label="Ròng (Thu − Chi)" value={money(stats.net)} sub={`Tỷ lệ tiết kiệm ${stats.savingsRate}%`} />
        <StatCard icon="📔" label="Nhật ký" value={String(stats.journalEntries)} sub={stats.journalMoodAvg ? `Tâm trạng trung bình ${stats.journalMoodAvg}/5` : 'Chưa chấm tâm trạng'} />
        <StatCard icon="🌱" label="Thói quen" value={`${stats.habitDays} ngày`} sub={`${stats.habitsActive} chuỗi hoạt động · dài nhất ${stats.habitMaxStreak}`} />
        <StatCard icon="📅" label="Sự kiện" value={String(stats.eventsInWeek)} sub={offset === 0 ? `${upcoming.length} lịch trong 7 ngày tới` : 'Trong tuần đã chọn'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800 lg:col-span-2" aria-labelledby="digest-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="digest-title" className="text-base font-bold text-slate-900 dark:text-white">Bản tổng kết tuần</h2>
            <button
              type="button"
              onClick={() => void generate()}
              disabled={aiLoading || !active}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {aiLoading ? <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Đang tổng kết…</> : digest ? <><RefreshCw className="h-4 w-4" /> Tạo lại</> : <><Sparkles className="h-4 w-4" /> Tạo bản tổng kết bằng AI</>}
            </button>
          </div>
          {!active && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-500 dark:bg-slate-900/40 dark:text-slate-400">Chưa có dữ liệu trong tuần này — hãy dùng Life OS một chút rồi quay lại tạo bản tổng kết.</p>}
          {aiError && (
            <div role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
              <div>{aiError}</div>
              <button type="button" onClick={() => void generate()} disabled={aiLoading} className="mt-1 font-semibold underline disabled:opacity-50">Thử lại</button>
            </div>
          )}
          {digest ? (
            <div className="mt-3 text-sm leading-6 text-slate-700 dark:text-slate-200"><ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={markdownComponents}>{digest}</ReactMarkdown></div>
          ) : (
            !aiError && <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">AI sẽ đọc số liệu tổng hợp và viết điểm sáng, điểm cần chú ý cùng3 gợi ý cho tuần tới.</p>
          )}
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-400 dark:border-slate-700 dark:text-slate-500">🔒 AI chỉ nhận các con số tổng hợp (việc, chi tiêu, thói quen, sự kiện) — không tiêu đề công việc, không nội dung nhật ký.</p>
        </section>

        {offset === 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-gray-800" aria-labelledby="upcoming-title">
            <h2 id="upcoming-title" className="text-base font-bold text-slate-900 dark:text-white">7 ngày tới</h2>
            {upcoming.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Chưa có sự kiện nào trong7 ngày tới.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {upcoming.map((item) => (
                  <li key={`${item.date}-${item.time || ''}-${item.title}`} className="flex items-baseline gap-2 text-sm">
                    <span className="shrink-0 rounded-lg bg-indigo-50 px-1.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">{item.date.slice(8, 10)}/{item.date.slice(5, 7)}</span>
                    <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-200" title={item.title}>{item.title}</span>
                    {item.time && <span className="shrink-0 text-xs text-slate-400">{item.time}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {reviewChips.length > 0 && (
        <section aria-labelledby="history-title">
          <h2 id="history-title" className="text-base font-bold text-slate-900 dark:text-white">Các bản tổng kết trước</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {reviewChips.map((review) => (
              <button
                key={review.id}
                type="button"
                onClick={() => { setOffset(weeksBetween(anchorStart, review.weekStart)); setLocalDigest(''); setAiError(''); }}
                className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-gray-800 dark:text-slate-300 dark:hover:border-indigo-600"
              >
                {formatWeekLabel({ start: review.weekStart, end: review.weekEnd })}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
