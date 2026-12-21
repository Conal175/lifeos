import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Auth } from './Auth';
import { signIn, signUp } from '../lib/supabase';

vi.mock('../context/AppContext', () => ({ useApp: () => ({ isAuthenticated: false, isLoading: false }) }));
vi.mock('../lib/supabase', () => ({ signIn: vi.fn(), signUp: vi.fn() }));

function renderAuth() { render(<MemoryRouter><Auth /></MemoryRouter>); }
function fillLogin() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'lan@example.test' } });
  fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'secret123' } });
}

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

describe('production authentication', () => {
  it('shows a Vietnamese login error and preserves the form', async () => {
    vi.mocked(signIn).mockRejectedValue(new Error('Invalid login credentials'));
    renderAuth(); fillLogin(); fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('Email hoặc mật khẩu không đúng');
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('lan@example.test');
  });

  it('explains email confirmation after registration', async () => {
    vi.mocked(signUp).mockResolvedValue({ user: { identities: [{ id: 'identity' }], confirmed_at: null } } as any);
    renderAuth(); fireEvent.click(screen.getByRole('button', { name: 'Đăng ký ngay' }));
    fireEvent.change(screen.getByLabelText('Họ và tên'), { target: { value: 'Lan' } });
    fireEvent.change(screen.getByLabelText('Email đăng ký'), { target: { value: 'lan@example.test' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu đăng ký'), { target: { value: 'secret123' } });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }));
    await waitFor(() => expect(signUp).toHaveBeenCalledWith('lan@example.test', 'secret123', 'Lan'));
    expect(await screen.findByText(/Vui lòng kiểm tra email/)).toBeTruthy();
  });

  it('rejects mismatched passwords without calling Supabase', async () => {
    renderAuth(); fireEvent.click(screen.getByRole('button', { name: 'Đăng ký ngay' }));
    fireEvent.change(screen.getByLabelText('Họ và tên'), { target: { value: 'Lan' } });
    fireEvent.change(screen.getByLabelText('Email đăng ký'), { target: { value: 'lan@example.test' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu đăng ký'), { target: { value: 'secret123' } });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), { target: { value: 'different' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(signUp).not.toHaveBeenCalled();
  });
});
