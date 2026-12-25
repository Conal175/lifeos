import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Layout } from './Layout';

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user-1', name: 'Lan', email: 'lan@example.test', avatar: 0 }, logout: vi.fn(), theme: 'light', toggleTheme: vi.fn(), language: 'vi', setLanguage: vi.fn(), retryProfile: vi.fn() }) }));
vi.mock('../hooks/useData', () => ({ useTableData: () => ({ data: [], error: null, refetch: vi.fn() }) }));

afterEach(cleanup);

describe('responsive navigation', () => {
  it('exposes grouped links and mobile quick navigation', () => {
    render(<MemoryRouter initialEntries={['/dashboard']}><Layout><div>Nội dung</div></Layout></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Giao dịch' }).getAttribute('href')).toBe('/finance');
    expect(screen.getByRole('link', { name: 'Tiết kiệm & Đầu tư' }).getAttribute('href')).toBe('/investments');
    expect(screen.queryByRole('link', { name: 'Quỹ tiết kiệm' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Đầu tư' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Ghi chú' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Nhật ký cá nhân' }).getAttribute('href')).toBe('/journal');
    expect(screen.getByRole('link', { name: 'Tổng quan' }).getAttribute('href')).toBe('/dashboard');
    expect(screen.getByRole('link', { name: 'Dashboard' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Báo cáo' }).getAttribute('href')).toBe('/reports');
    expect(screen.getByRole('link', { name: 'Đánh giá tuần' }).getAttribute('href')).toBe('/weekly');
    expect(screen.getByRole('link', { name: 'Lịch' }).getAttribute('href')).toBe('/calendar');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhanh' }));
    expect(screen.getByRole('dialog', { name: 'Thêm nhanh' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Thêm nhanh' })).toBeNull();
  });

  it('opens global quick add directly to transactions on the finance page', () => {
    render(<MemoryRouter initialEntries={['/finance']}><Layout><div>Nội dung</div></Layout></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhanh' }));
    expect(screen.getByRole('dialog', { name: 'Thêm nhanh' })).toBeTruthy(); expect(screen.getByRole('button', { name: 'Giao dịch' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('marks the combined finance item active on either tab', () => {
    render(<MemoryRouter initialEntries={['/investments?tab=savings']}><Layout><div>Nội dung</div></Layout></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Tiết kiệm & Đầu tư' }).getAttribute('aria-current')).toBe('page');
  });

  it('opens the mobile menu and closes it with Escape', () => {
    render(<MemoryRouter initialEntries={['/dashboard']}><Layout><div>Nội dung</div></Layout></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Cài đặt AI' }).getAttribute('href')).toBe('/assistant/settings');
    const menu = screen.getByRole('button', { name: 'Mở menu' });
    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('Điều hướng Life OS').className).toContain('visible');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByLabelText('Điều hướng Life OS').className).toContain('invisible');
  });
});
