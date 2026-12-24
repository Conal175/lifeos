import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, ErrorBoundary } from './App';

vi.mock('./context/AppContext', () => ({ AppProvider: ({ children }: { children: ReactNode }) => children, useApp: () => ({ isAuthenticated: false, isLoading: false }) }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('production routing', () => {
  it('keeps the public homepage at / and exposes the legal links without a redirect', () => {
    window.history.replaceState({}, '', '/');
    render(<App />);
    expect(window.location.pathname).toBe('/');
    expect(screen.getByRole('heading', { name: 'Life OS' })).toBeTruthy();
    expect(screen.getByText(/Life OS giúp bạn quản lý công việc, lịch, tài chính cá nhân/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Chính sách quyền riêng tư' }).getAttribute('href')).toBe('/privacy');
    expect(screen.getByRole('link', { name: 'Điều khoản sử dụng' }).getAttribute('href')).toBe('/terms');
  });
});

describe('production error boundary', () => {
  it('shows a safe recovery screen without exposing the stack', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function Broken(): never { throw new Error('private stack details'); }
    render(<ErrorBoundary><Broken /></ErrorBoundary>);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Life OS gặp sự cố hiển thị');
    expect(alert.textContent).not.toContain('private stack details');
    expect(screen.getByRole('button', { name: 'Tải lại trang' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Về Dashboard' }).getAttribute('href')).toBe('/dashboard');
  });
});
