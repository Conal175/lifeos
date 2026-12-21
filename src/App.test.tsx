import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './App';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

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
