import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Layout } from './Layout';

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { name: 'Lan', email: 'lan@example.test', avatar: 0 }, logout: vi.fn(), theme: 'light', toggleTheme: vi.fn(), language: 'vi', setLanguage: vi.fn(), retryProfile: vi.fn() }) }));
vi.mock('../hooks/useData', () => ({ useTableData: () => ({ data: [], error: null, refetch: vi.fn() }) }));

afterEach(cleanup);

describe('responsive navigation', () => {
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
