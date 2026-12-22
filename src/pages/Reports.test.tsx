import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Reports } from './Reports';

vi.mock('../hooks/useData', () => ({ useTableData: () => ({ data: [], isLoading: false, error: null, refetch: vi.fn() }) }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
afterEach(cleanup);

describe('report date range', () => {
  it('shows the exact range and updates it when the period changes', () => {
    render(<Reports />);
    const initial = screen.getByText(/Khoảng ngày:/).textContent;
    expect(initial).toMatch(/\d{2}\/\d{2}\/\d{4} – \d{2}\/\d{2}\/\d{4}/);
    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    expect(screen.getByRole('button', { name: 'Tuần' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/Khoảng ngày:/).textContent).not.toBe(initial);
  });
});
