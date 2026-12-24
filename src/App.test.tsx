import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, ErrorBoundary } from './App';

const state = vi.hoisted(() => ({ authenticated: false }));
vi.mock('./context/AppContext', () => ({ AppProvider: ({ children }: { children: ReactNode }) => children, useApp: () => ({ isAuthenticated: state.authenticated, isLoading: false, user: state.authenticated ? { id: 'user' } : null }) }));
vi.mock('./components/Layout', () => ({ Layout: ({ children }: { children: ReactNode }) => children }));
vi.mock('./pages/Journal', () => ({ JournalPage: () => <h1>Nhật ký cá nhân</h1> }));
vi.mock('./pages/Dashboard', () => ({ Dashboard: () => <h1>Dashboard</h1> }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); state.authenticated = false; });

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

  it('redirects the retired notes route to journal', () => {
    state.authenticated = true; window.history.replaceState({}, '', '/notes');
    render(<App />);
    expect(window.location.pathname).toBe('/journal'); expect(screen.getByRole('heading', { name: 'Nhật ký cá nhân' })).toBeTruthy();
  });

  it('keeps the retired notes route protected when signed out', () => {
    window.history.replaceState({}, '', '/notes'); render(<App />); expect(window.location.pathname).toBe('/auth');
  });

  it('redirects reports to the canonical dashboard and preserves its filter and section', () => {
    state.authenticated = true; window.history.replaceState({}, '', '/reports?period=year#finance-overview');
    render(<App />);
    expect(window.location.pathname).toBe('/dashboard'); expect(window.location.search).toBe('?period=year'); expect(window.location.hash).toBe('#finance-overview');
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
  });

  it('keeps the retired reports route protected when signed out', () => {
    window.history.replaceState({}, '', '/reports'); render(<App />); expect(window.location.pathname).toBe('/auth');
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
