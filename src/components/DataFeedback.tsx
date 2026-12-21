import { getErrorMessage } from '../utils/errors';

interface DataFeedbackProps {
  error?: unknown;
  mutationError?: unknown;
  onRetry?: () => unknown;
}

export function DataFeedback({ error, mutationError, onRetry }: DataFeedbackProps) {
  if (!error && !mutationError) return null;
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
      {Boolean(error) && <div className="flex flex-wrap items-center justify-between gap-2"><span>Không thể tải dữ liệu: {getErrorMessage(error)}</span>{onRetry && <button type="button" onClick={onRetry} className="font-semibold underline">Thử lại</button>}</div>}
      {Boolean(mutationError) && <div>{getErrorMessage(mutationError)}</div>}
    </div>
  );
}
