import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Auth } from './Auth';
import { signIn, signUp, requestPasswordReset, setNewPassword } from '../lib/supabase';

vi.mock('../context/AppContext', () => ({ useApp: () => ({ isAuthenticated: false, isLoading: false }) }));
vi.mock('../lib/supabase', () => ({ signIn: vi.fn(), signUp: vi.fn(), requestPasswordReset: vi.fn(), setNewPassword: vi.fn() }));

function renderAuth() { render(<MemoryRouter><Auth /></MemoryRouter>); }
function fillLogin() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'lan@example.test' } });
  fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'secret123' } });
}

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

describe('production authentication', () => {
  it('shows public product information and links to both legal pages without signing in', () => {
    renderAuth();
    expect(screen.getByRole('region', { name: 'Về Life OS' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Thông tin pháp lý' })).toBeTruthy();
    expect(screen.getByText(/Life OS giúp bạn quản lý công việc, lịch, tài chính cá nhân/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Chính sách quyền riêng tư' }).getAttribute('href')).toBe('/privacy');
    expect(screen.getByRole('link', { name: 'Điều khoản sử dụng' }).getAttribute('href')).toBe('/terms');
  });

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

  it('requests a password reset without revealing whether an account exists', async () => {
    vi.mocked(requestPasswordReset).mockResolvedValue(undefined);
    renderAuth(); fireEvent.click(screen.getByRole('button', { name: 'Quên mật khẩu?' }));
    fireEvent.change(screen.getByLabelText('Email đặt lại mật khẩu'), { target: { value: 'lan@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi liên kết đặt lại' }));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(requestPasswordReset).toHaveBeenCalledWith('lan@example.test', `${window.location.origin}/auth?reset=1`);
  });

  it('updates a password from a recovery link only after confirmation', async () => {
    vi.mocked(setNewPassword).mockResolvedValue(undefined);
    render(<MemoryRouter initialEntries={['/auth?reset=1']}><Auth /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Mật khẩu mới'), { target: { value: 'newsecret' } });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), { target: { value: 'different' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
    expect((await screen.findByRole('alert')).textContent).toContain('không khớp');
    expect(setNewPassword).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), { target: { value: 'newsecret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
    expect(await screen.findByText('Đã cập nhật mật khẩu.')).toBeTruthy();
    expect(setNewPassword).toHaveBeenCalledWith('newsecret');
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
