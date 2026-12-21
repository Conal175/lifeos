import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);
import { DataFeedback } from './DataFeedback';

describe('data feedback', () => {
  it('shows errors and a retry action', () => {
    const retry = vi.fn();
    render(<DataFeedback error={new Error('Failed to fetch')} onRetry={retry} />);
    expect(screen.getByRole('alert').textContent).toContain('Không thể tải dữ liệu');
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it('shows a mutation error without a retry button', () => {
    render(<DataFeedback mutationError={new Error('Failed to fetch')} />);
    expect(screen.getByRole('alert').textContent).toContain('dữ liệu bạn đang nhập vẫn được giữ');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
