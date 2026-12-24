import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { Eye, EyeOff, Mail, Lock, User as UserIcon, X, CheckCircle, Cloud } from 'lucide-react';
import { signIn as supabaseSignIn, signUp as supabaseSignUp, requestPasswordReset, setNewPassword } from '../lib/supabase';
import { getErrorMessage } from '../utils/errors';

export function Auth() {
  const [showPassword, setShowPassword] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [newPassword, setNewPasswordValue] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoverySuccess, setRecoverySuccess] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { isAuthenticated, isLoading } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const recovery = new URLSearchParams(location.search).get('reset') === '1' || new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery';

  useEffect(() => {
    if (isAuthenticated && !isLoading && !recovery) {
      navigate('/dashboard', { replace: true });
    }
  }, [isAuthenticated, isLoading, navigate, recovery]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setFieldErrors({});
    setLoading(true);

    if (!formData.email.trim() || !formData.password) {
      setFieldErrors({ ...(!formData.email.trim() ? { email: 'Vui lòng nhập email.' } : {}), ...(!formData.password ? { password: 'Vui lòng nhập mật khẩu.' } : {}) });
      setError('Vui lòng nhập đầy đủ thông tin');
      setLoading(false);
      return;
    }

    try {
      await supabaseSignIn(formData.email.trim(), formData.password);
    } catch (err) {
      const errorMessage = getErrorMessage(err);
      if (/invalid login credentials|invalid_credentials/i.test(errorMessage)) { setError('Email hoặc mật khẩu không đúng.'); setFieldErrors({ email: 'Kiểm tra email hoặc mật khẩu.', password: 'Kiểm tra email hoặc mật khẩu.' }); }
      else if (/email not confirmed|email_not_confirmed/i.test(errorMessage)) { setError('Vui lòng xác nhận email của bạn trước khi đăng nhập.'); setFieldErrors({ email: 'Email này chưa được xác nhận.' }); }
      else setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const reset = async (event: React.FormEvent) => {
    event.preventDefault(); setResetError('');
    if (!resetEmail.trim()) { setResetError('Vui lòng nhập email.'); return; }
    setResetLoading(true);
    try { await requestPasswordReset(resetEmail.trim(), `${window.location.origin}/auth?reset=1`); setResetSent(true); }
    catch (cause) { setResetError(getErrorMessage(cause)); }
    finally { setResetLoading(false); }
  };
  const savePassword = async (event: React.FormEvent) => {
    event.preventDefault(); setRecoveryError('');
    if (newPassword.length < 6) { setRecoveryError('Mật khẩu phải có ít nhất 6 ký tự.'); return; }
    if (newPassword !== confirmPassword) { setRecoveryError('Mật khẩu xác nhận không khớp.'); return; }
    setResetLoading(true);
    try { await setNewPassword(newPassword); setRecoverySuccess(true); }
    catch (cause) { const message = getErrorMessage(cause); setRecoveryError(/session|token|expired|invalid/i.test(message) ? 'Liên kết đặt lại không hợp lệ hoặc đã hết hạn. Hãy yêu cầu email mới.' : message); }
    finally { setResetLoading(false); }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500">
        <div className="w-16 h-16 border-4 border-white border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-white font-medium text-lg">Đang kết nối đám mây...</p>
      </div>
    );
  }

  if (recovery) return <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 p-4"><div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl dark:bg-gray-800"><h1 className="mb-2 text-2xl font-bold text-gray-900 dark:text-white">Đặt lại mật khẩu</h1>{recoverySuccess ? <><p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">Đã cập nhật mật khẩu.</p><button type="button" onClick={() => navigate('/dashboard', { replace: true })} className="mt-4 w-full rounded-lg bg-indigo-600 py-3 font-semibold text-white">Vào Life OS</button></> : <form onSubmit={savePassword} className="space-y-4"><p className="text-sm text-gray-600 dark:text-gray-400">Mở liên kết từ email đặt lại mật khẩu để tiếp tục.</p><label className="block text-sm text-gray-700 dark:text-gray-200">Mật khẩu mới<input type="password" aria-label="Mật khẩu mới" autoComplete="new-password" minLength={6} required value={newPassword} onChange={event => setNewPasswordValue(event.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /></label><label className="block text-sm text-gray-700 dark:text-gray-200">Xác nhận mật khẩu mới<input type="password" aria-label="Xác nhận mật khẩu mới" autoComplete="new-password" minLength={6} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /></label>{recoveryError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-600">{recoveryError}</p>}<button type="submit" disabled={resetLoading} className="w-full rounded-lg bg-indigo-600 py-3 font-semibold text-white disabled:opacity-50">{resetLoading ? 'Đang lưu…' : 'Lưu mật khẩu mới'}</button></form>}</div></div>;

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 p-4">
      <div className="w-full max-w-md bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-8">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 bg-clip-text text-transparent mb-3">Life OS</h1>
          <p className="text-gray-600 dark:text-gray-400 italic">Your potential is endless.</p>
          <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400">
            <Cloud className="w-4 h-4" /> Đám mây (Supabase)
          </div>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="email"
              placeholder="Email"
              aria-label="Email"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
              autoComplete="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className="w-full pl-10 pr-4 py-3 border dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-indigo-500 dark:bg-gray-700 dark:text-white"
              required
            />
          </div>
          {fieldErrors.email && <p id="login-email-error" className="-mt-2 text-xs text-red-600">{fieldErrors.email}</p>}

          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type={showPassword ? 'text' : 'password'}
              placeholder="Mật khẩu"
              aria-label="Mật khẩu"
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
              autoComplete="current-password"
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              className="w-full pl-10 pr-12 py-3 border dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-indigo-500 dark:bg-gray-700 dark:text-white"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </button>
          </div>
          {fieldErrors.password && <p id="login-password-error" className="-mt-2 text-xs text-red-600">{fieldErrors.password}</p>}
          <div className="text-right"><button type="button" onClick={() => { setResetEmail(formData.email); setResetSent(false); setResetError(''); setShowReset(true); }} className="text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Quên mật khẩu?</button></div>

          {error && <div role="alert" className="bg-red-50 text-red-600 p-3 rounded-lg text-sm">{error}</div>}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-3 rounded-lg font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {loading ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div> : 'Đăng nhập'}
          </button>
        </form>

        <div className="mt-6 text-center">
          <p className="text-gray-600 dark:text-gray-400">
            Chưa có tài khoản?{' '}
            <button onClick={() => setShowRegisterModal(true)} className="text-indigo-600 font-semibold hover:underline">
              Đăng ký ngay
            </button>
          </p>
        </div>
        <section aria-labelledby="lifeos-public-info" className="mt-6 border-t border-gray-200 pt-4 text-center dark:border-gray-700">
          <h2 id="lifeos-public-info" className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Về Life OS</h2>
          <p className="text-xs leading-5 text-gray-600 dark:text-gray-300">Life OS giúp bạn quản lý công việc, lịch, tài chính cá nhân, mục tiêu, ghi chú và nhật ký. Bạn có thể kết nối Google Calendar để đồng bộ lịch khi muốn.</p>
          <div role="group" aria-label="Thông tin pháp lý">
            <p className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs font-semibold">
              <a href="/privacy" className="text-indigo-600 hover:underline dark:text-indigo-400">Chính sách quyền riêng tư</a>
              <a href="/terms" className="text-indigo-600 hover:underline dark:text-indigo-400">Điều khoản sử dụng</a>
            </p>
          </div>
        </section>
      </div>

      {showRegisterModal && <RegisterModal onClose={() => setShowRegisterModal(false)} />}
      {showReset && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><div role="dialog" aria-modal="true" aria-labelledby="reset-title" className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-gray-800"><button type="button" onClick={() => setShowReset(false)} aria-label="Đóng quên mật khẩu" className="absolute right-4 top-4 text-gray-400"><X className="h-5 w-5" /></button><h2 id="reset-title" className="text-xl font-bold text-gray-900 dark:text-white">Quên mật khẩu?</h2>{resetSent ? <p role="status" className="mt-4 text-sm text-emerald-600 dark:text-emerald-400">Nếu email đã đăng ký, bạn sẽ nhận được liên kết đặt lại mật khẩu.</p> : <form onSubmit={reset} className="mt-4 space-y-3"><p className="text-sm text-gray-600 dark:text-gray-400">Nhập email để nhận liên kết đặt lại mật khẩu.</p><input type="email" aria-label="Email đặt lại mật khẩu" required value={resetEmail} onChange={event => setResetEmail(event.target.value)} className="w-full rounded-lg border px-3 py-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white" />{resetError && <p role="alert" className="text-sm text-red-600">{resetError}</p>}<button type="submit" disabled={resetLoading} className="w-full rounded-lg bg-indigo-600 py-2 font-semibold text-white disabled:opacity-50">{resetLoading ? 'Đang gửi…' : 'Gửi liên kết đặt lại'}</button></form>}</div></div>}
    </main>
  );
}

function RegisterModal({ onClose }: { onClose: () => void }) {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [success, setSuccess] = useState(false);
  const [needsEmailConfirmation, setNeedsEmailConfirmation] = useState(false);
  const [formData, setFormData] = useState({ name: '', email: '', password: '', confirmPassword: '' });
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string; password?: string; confirm?: string }>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setFieldErrors({});
    setLoading(true);

    if (!formData.name.trim() || !formData.email.trim()) { setFieldErrors({ ...(!formData.name.trim() ? { name: 'Vui lòng nhập họ tên.' } : {}), ...(!formData.email.trim() ? { email: 'Vui lòng nhập email.' } : {}) }); setLoading(false); return; }
    if (formData.password.length < 6) { setFieldErrors({ password: 'Mật khẩu phải có ít nhất 6 ký tự.' }); setLoading(false); return; }
    if (formData.password !== formData.confirmPassword) {
      setFieldErrors({ confirm: 'Mật khẩu xác nhận không khớp.' });
      setLoading(false); return;
    }

    try {
      const { user } = await supabaseSignUp(formData.email.trim(), formData.password, formData.name.trim());
      if (user) {
        if (user.identities && user.identities.length === 0) {
          setFieldErrors({ email: 'Email đã được sử dụng. Vui lòng sử dụng email khác.' });
        } else if (!user.confirmed_at) {
          setNeedsEmailConfirmation(true);
          setSuccess(true);
        } else {
          setSuccess(true);
        }
      } else {
        setNeedsEmailConfirmation(true);
        setSuccess(true);
      }
    } catch (err) {
      const message = getErrorMessage(err);
      if (/already registered|user_already_exists/i.test(message)) setFieldErrors({ email: 'Email đã được sử dụng. Vui lòng sử dụng email khác.' }); else setError(message);
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
        <div role="dialog" aria-modal="true" aria-labelledby="register-title" className="bg-white dark:bg-gray-800 rounded-2xl p-8 w-full max-w-md text-center">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle className="w-12 h-12 text-green-500" />
          </div>
          <h2 id="register-title" className="text-2xl font-bold mb-2">Đăng ký thành công! 🎉</h2>
          {needsEmailConfirmation && <p className="text-sm text-gray-600 dark:text-gray-300">Vui lòng kiểm tra email và xác nhận tài khoản trước khi đăng nhập.</p>}
          <button onClick={onClose} className="w-full bg-indigo-600 text-white py-3 rounded-lg mt-4">
            {needsEmailConfirmation ? 'Đã hiểu' : 'Đăng nhập ngay'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="register-title" className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-8 w-full max-w-md relative">
        <button onClick={onClose} aria-label="Đóng đăng ký" className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"><X className="w-6 h-6" /></button>
        <div className="text-center mb-6">
          <h2 id="register-title" className="text-2xl font-bold text-gray-900 dark:text-white">Tạo tài khoản mới</h2>
        </div>
        <form onSubmit={handleRegister} className="space-y-4">
          <div className="relative"><UserIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" /><input type="text" placeholder="Họ và tên" aria-label="Họ và tên" aria-invalid={Boolean(fieldErrors.name)} autoComplete="name" autoFocus value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="w-full pl-10 pr-4 py-3 border rounded-lg" required /></div>{fieldErrors.name && <p role="alert" className="-mt-2 text-xs text-red-600">{fieldErrors.name}</p>}
          <div className="relative"><Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" /><input type="email" placeholder="Email" aria-label="Email đăng ký" aria-invalid={Boolean(fieldErrors.email)} autoComplete="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} className="w-full pl-10 pr-4 py-3 border rounded-lg" required /></div>{fieldErrors.email && <p role="alert" className="-mt-2 text-xs text-red-600">{fieldErrors.email}</p>}
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input type={showPassword ? 'text' : 'password'} placeholder="Mật khẩu" aria-label="Mật khẩu đăng ký" aria-invalid={Boolean(fieldErrors.password)} autoComplete="new-password" minLength={6} value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} className="w-full pl-10 pr-12 py-3 border rounded-lg" required />
            <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ẩn mật khẩu đăng ký' : 'Hiện mật khẩu đăng ký'} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">{showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}</button>
          </div>{fieldErrors.password && <p role="alert" className="-mt-2 text-xs text-red-600">{fieldErrors.password}</p>}
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input type={showConfirmPassword ? 'text' : 'password'} placeholder="Xác nhận mật khẩu" aria-label="Xác nhận mật khẩu" aria-invalid={Boolean(fieldErrors.confirm)} autoComplete="new-password" minLength={6} value={formData.confirmPassword} onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })} className="w-full pl-10 pr-12 py-3 border rounded-lg" required />
            <button type="button" onClick={() => setShowConfirmPassword(!showConfirmPassword)} aria-label={showConfirmPassword ? 'Ẩn xác nhận mật khẩu' : 'Hiện xác nhận mật khẩu'} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">{showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}</button>
          </div>{fieldErrors.confirm && <p role="alert" className="-mt-2 text-xs text-red-600">{fieldErrors.confirm}</p>}
          {error && <div role="alert" className="bg-red-50 text-red-600 p-3 rounded-lg text-sm">{error}</div>}
          <button type="submit" disabled={loading} className="w-full bg-green-600 text-white py-3 rounded-lg font-medium disabled:opacity-50">{loading ? 'Đang xử lý...' : 'Đăng ký'}</button>
        </form>
      </div>
    </div>
  );
}