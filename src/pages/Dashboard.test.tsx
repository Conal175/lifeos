import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from './Dashboard';
import { getLocalDateString } from '../utils/date';

const data = vi.hoisted(() => ({ tasks: [] as any[] }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { name: 'Lan', avatar: 0 }, theme: 'light' }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'tasks' ? data.tasks : [], isLoading: false, error: null, refetch: vi.fn() }) }));

afterEach(() => { cleanup(); data.tasks = []; });

describe('dashboard polish', () => {
  it('links to the assistant and explains empty chart data', () => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: 'Mở trợ lý AI để tạo kế hoạch' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tóm tắt hôm nay bằng AI' }));
    expect(screen.getByRole('link', { name: 'Mở trợ lý AI để tạo kế hoạch' }).getAttribute('href')).toBe('/assistant');
    expect(screen.getByText('Chưa có giao dịch trong 7 ngày gần nhất.')).toBeTruthy();
    expect(screen.getByText('Chưa có chi tiêu trong 60 ngày gần nhất.')).toBeTruthy();
  });

  it('exposes task progress to assistive technology', () => {
    const today = getLocalDateString();
    data.tasks = [{ id: 'task', dueDate: today, completed: true, completedAt: `${today}T12:00:00` }];
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(screen.getByRole('progressbar', { name: 'Tiến độ công việc hôm nay' }).getAttribute('aria-valuenow')).toBe('100');
  });
});
