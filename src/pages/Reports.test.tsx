import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Reports } from './Reports';
import { MemoryRouter } from 'react-router-dom';

const data = vi.hoisted(() => ({ investments: [] as any[] }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'investments' ? data.investments : [], isLoading: false, error: null, refetch: vi.fn() }) }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
afterEach(() => { cleanup(); data.investments = []; });

describe('report date range', () => {
  it('shows a separate investment snapshot and link', () => {
    data.investments = [{ id: 'i', name: 'Sổ', type: 'deposit', quantity: 1, avgPrice: 100, currentPrice: 100, principal: 100, annualRate: 5, startDate: '2026-01-01', maturityDate: '2026-12-31', interestReceived: 2 }];
    render(<MemoryRouter><Reports /></MemoryRouter>);
    const section = screen.getByRole('region', { name: 'Đầu tư và lãi ngân hàng' });
    expect(section.textContent).toContain('100 ₫'); expect(section.textContent).toContain('102 ₫'); expect(section.textContent).toContain('2 ₫');
    expect(screen.getByRole('link', { name: 'Mở Đầu tư' }).getAttribute('href')).toBe('/investments?tab=investments');
    expect(screen.getByRole('link', { name: 'Mở Quỹ tiết kiệm' }).getAttribute('href')).toBe('/investments?tab=savings');
  });

  it('shows the exact range and updates it when the period changes', () => {
    render(<MemoryRouter><Reports /></MemoryRouter>);
    const initial = screen.getByText(/Khoảng ngày:/).textContent;
    expect(initial).toMatch(/\d{2}\/\d{2}\/\d{4} – \d{2}\/\d{2}\/\d{4}/);
    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    expect(screen.getByRole('button', { name: 'Tuần' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/Khoảng ngày:/).textContent).not.toBe(initial);
  });
});
