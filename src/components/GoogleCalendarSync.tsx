import { useEffect, useRef, useState } from 'react';
import { CalendarDays, CheckCircle2, ChevronDown, ChevronUp, Link2, RefreshCw, ShieldCheck, Unlink } from 'lucide-react';
import { GOOGLE_CALENDAR_FUTURE_DAYS, GOOGLE_CALENDAR_PAST_DAYS, type GoogleCalendarStatus } from '../../shared/google-calendar';
import { completeGoogleCalendar, connectGoogleCalendar, disconnectGoogleCalendar, getGoogleCalendarStatus, syncGoogleCalendar } from '../lib/google-calendar';
import { getErrorMessage } from '../utils/errors';

interface Props { userId?: string; onSynced?: () => void | Promise<unknown>; onStatusChange?: (status: GoogleCalendarStatus | null) => void }
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-2 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 sm:px-3 sm:text-sm dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700';
const primaryClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-2 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:px-3 sm:text-sm';

function clearCallback() { const url = new URL(window.location.href); url.searchParams.delete('google_callback'); url.searchParams.delete('google_error'); window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`); }
const preferenceKey = (userId?: string) => userId ? `lifeos:google-calendar-sync:collapsed:${userId}` : '';
function readCollapsed(userId?: string) { try { return Boolean(userId && window.localStorage.getItem(preferenceKey(userId)) === 'true'); } catch { return false; } }

export function GoogleCalendarSync({ userId, onSynced, onStatusChange }: Props) {
  const [status, setStatus] = useState<GoogleCalendarStatus | null>(null);
  const [busy, setBusy] = useState<'status' | 'connect' | 'complete' | 'sync' | 'disconnect' | null>('status');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [collapsed, setCollapsed] = useState(() => readCollapsed(userId));
  const [statusAttempt, setStatusAttempt] = useState(0);
  useEffect(() => { setCollapsed(readCollapsed(userId)); }, [userId]);
  const toggleCollapsed = () => { const next = !collapsed; setCollapsed(next); try { if (userId) window.localStorage.setItem(preferenceKey(userId), String(next)); } catch { /* The panel still works when storage is unavailable. */ } };
  const active = useRef(true);
  const currentUser = useRef(userId); currentUser.current = userId;
  const initialRun = useRef<string | null>(null);
  const syncInFlight = useRef(false);
  const isCurrent = () => active.current && currentUser.current === userId;
  const synced = useRef(onSynced); synced.current = onSynced;
  const statusChanged = useRef(onStatusChange); statusChanged.current = onStatusChange;
  useEffect(() => { statusChanged.current?.(status); }, [status]);

  const sync = async (automatic = false) => {
    if (!userId || syncInFlight.current) return;
    syncInFlight.current = true; setBusy('sync'); if (!automatic) { setError(''); setNotice(''); setWarnings([]); }
    try {
      const result = await syncGoogleCalendar(); if (!isCurrent()) return;
      setStatus(result); setWarnings(result.warnings || []); try { await synced.current?.(); } catch { /* The Google sync itself succeeded. */ } if (isCurrent()) setNotice(`Đã đồng bộ ${result.synced} sự kiện${result.calendarsSynced ? ` từ ${result.calendarsSynced} lịch` : ''}${result.removed ? `; gỡ ${result.removed} sự kiện cũ` : ''}.`);
    } catch (reason) { if (isCurrent()) setError(getErrorMessage(reason) || 'Không thể đồng bộ Google Calendar. Vui lòng thử lại.'); }
    finally { syncInFlight.current = false; if (isCurrent()) setBusy(null); }
  };
  const syncRef = useRef(sync); syncRef.current = sync;
  useEffect(() => { if (!status?.connected || !status.configured) return; const refresh = () => { if (document.visibilityState !== 'hidden') void syncRef.current(true); }; const timer = window.setInterval(refresh, 60_000); window.addEventListener('focus', refresh); return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); }; }, [status?.connected, status?.configured, userId]);

  useEffect(() => {
    active.current = true;
    if (!userId) { initialRun.current = null; setBusy(null); setStatus(null); setError(''); setNotice(''); setWarnings([]); return () => { active.current = false; }; }
    if (initialRun.current === userId) return () => { active.current = false; };
    initialRun.current = userId; setStatus(null); setConfirmDisconnect(false);
    const load = async () => {
      setBusy('status'); setError(''); setNotice(''); setWarnings([]);
      const url = new URL(window.location.href); const callback = url.searchParams.get('google_callback') === '1'; const callbackError = url.searchParams.get('google_error');
      if (callbackError) { clearCallback(); setError(callbackError === 'denied' ? 'Bạn đã hủy kết nối Google Calendar. Có thể thử lại bất kỳ lúc nào.' : 'Phiên kết nối Google không hợp lệ hoặc đã hết hạn. Hãy kết nối lại.'); }
      if (callback) {
        clearCallback(); setBusy('complete');
        try { const result = await completeGoogleCalendar(); if (!isCurrent()) return; setStatus(result); setNotice('Đã kết nối Google Calendar cho tài khoản Life OS này.'); await sync(true); return; }
        catch (reason) { if (isCurrent()) setError(getErrorMessage(reason) || 'Không thể hoàn tất kết nối Google Calendar.'); }
      }
      try {
        const result = await getGoogleCalendarStatus(); if (!isCurrent()) return; setStatus(result); setBusy(null);
        if (result.connected && result.configured && !callback) await sync(true);
      } catch (reason) { if (isCurrent()) { setError(previous => previous || getErrorMessage(reason) || 'Không thể kiểm tra kết nối Google Calendar.'); setBusy(null); } }
    };
    void load();
    return () => { active.current = false; };
  }, [userId, statusAttempt]);

  const connect = async () => {
    if (!userId || busy) return; setBusy('connect'); setError(''); setNotice('');
    try { const result = await connectGoogleCalendar(); window.location.assign(result.url); }
    catch (reason) { if (isCurrent()) { setError(getErrorMessage(reason) || 'Không thể bắt đầu kết nối Google Calendar.'); setBusy(null); } }
  };
  const disconnect = async () => {
    if (!userId || busy) return; setBusy('disconnect'); setError(''); setNotice(''); setWarnings([]);
    try { const result = await disconnectGoogleCalendar(); if (!isCurrent()) return; setStatus(result); setConfirmDisconnect(false); try { await synced.current?.(); } catch { /* Local disconnect already succeeded. */ } if (isCurrent()) setNotice('Đã ngắt kết nối và gỡ bản sao sự kiện Google trong Life OS. Lịch Google không bị thay đổi.'); }
    catch (reason) { if (isCurrent()) setError(getErrorMessage(reason) || 'Không thể ngắt kết nối Google Calendar.'); }
    finally { if (isCurrent()) setBusy(null); }
  };
  const warning = warnings.length ? warnings.join(' ') : status?.lastError;
  const reconnectSuggested = Boolean(error || status?.lastError && /kết nối lại|cấp quyền|token|hết hạn/i.test(status.lastError));
  const summary = busy === 'sync' ? 'Đang đồng bộ…' : error ? 'Không thể đồng bộ. Mở rộng để xem chi tiết.' : warning ? 'Có cảnh báo đồng bộ. Mở rộng để xem chi tiết.' : notice || (busy === 'status' ? 'Đang kiểm tra kết nối…' : busy === 'complete' ? 'Đang hoàn tất kết nối Google…' : status?.connected ? `Đã kết nối${status.calendars?.length ? ` · ${status.calendars.length} lịch` : ''}` : status ? 'Chưa kết nối' : '');

  return <section id="google-calendar-sync" aria-label="Đồng bộ Google Calendar" className="lifeos-panel scroll-mt-24 space-y-3 p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><CalendarDays className="h-4 w-4 text-indigo-500" /> Google Calendar <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">Google ↔ Life OS</span></h2>{!collapsed && <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Mỗi tài khoản Life OS kết nối Google riêng. Đồng bộ tất cả lịch có quyền truy cập; mặc định {GOOGLE_CALENDAR_PAST_DAYS} ngày trước–{GOOGLE_CALENDAR_FUTURE_DAYS} ngày tới. Tạo, sửa và xóa từ web được gửi trực tiếp lên Google; lịch tự kiểm tra mỗi phút khi mở.</p>}{collapsed && summary && <p aria-live="polite" className={`mt-1 text-xs leading-5 ${error ? 'text-red-600 dark:text-red-300' : warning ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}`}>{summary}</p>}</div><button type="button" data-google-toggle="true" aria-expanded={!collapsed} aria-controls="google-calendar-sync-content" onClick={toggleCollapsed} className={`${buttonClass} min-h-9 shrink-0`}>{collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}{collapsed ? 'Mở rộng' : 'Thu gọn'}</button></div>
    <div id="google-calendar-sync-content" hidden={collapsed} className="space-y-3">{!collapsed && <>
    {status?.connected && <div className="text-xs leading-5 text-slate-600 dark:text-slate-300"><div className="flex flex-wrap items-center gap-2"><p className="min-w-0 break-all font-semibold">{status.googleEmail || status.calendarName || 'Tài khoản Google'}</p><span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /> Đã kết nối</span></div>{status.calendarName && status.calendarName !== status.googleEmail && <p className="break-words">{status.calendarName}</p>}{status.lastSyncedAt && <p>Đồng bộ gần nhất: {new Date(status.lastSyncedAt).toLocaleString('vi-VN')}</p>}</div>}
    {status?.connected && status.canEdit === true && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">Đã cấp quyền sửa sự kiện Google. Tạo, sửa và xóa được đồng bộ hai chiều.</p>}
    {status?.connected && status.canManage !== true && status.canEdit === true && <p className="text-xs text-amber-700 dark:text-amber-300">Bạn có quyền sửa sự kiện; để tạo hoặc quản lý lịch phụ, hãy kết nối lại và cấp quyền quản lý lịch.</p>}
    {status?.connected && status.canEdit !== true && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">Kết nối hiện tại chỉ có quyền đọc. Bấm “Cấp quyền sửa” để cho phép Life OS sửa sự kiện trên Google.</p>}
    {status && !status.configured && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">Quản trị viên cần cấu hình Google OAuth trên máy chủ trước khi có thể kết nối hoặc đồng bộ.</p>}
    {warning && !error && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{warning}</p>}
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p>}
    <div className="flex flex-wrap items-center gap-2">
      {!status?.connected && <button type="button" data-google-connect="true" onClick={() => void connect()} disabled={!userId || Boolean(busy)} className={primaryClass}><Link2 className="h-4 w-4" />{busy === 'connect' ? 'Đang chuyển tới Google…' : 'Kết nối Google Calendar'}</button>}
      {!status && error && <button type="button" onClick={() => { initialRun.current = null; setStatusAttempt(value => value + 1); }} disabled={Boolean(busy)} className={buttonClass}><RefreshCw className="h-4 w-4" /> Thử lại</button>}
      {status?.connected && <><button type="button" onClick={() => void sync()} disabled={!status.configured || Boolean(busy)} className={primaryClass}><RefreshCw className={`h-4 w-4 ${busy === 'sync' ? 'animate-spin' : ''}`} />{busy === 'sync' ? 'Đang đồng bộ…' : 'Đồng bộ ngay'}</button>{(status.canEdit !== true || status.canManage !== true || reconnectSuggested) && <button type="button" data-google-reauthorize={status.canEdit !== true || status.canManage !== true ? 'true' : undefined} onClick={() => void connect()} disabled={!status.configured || Boolean(busy)} className={buttonClass}><Link2 className="h-4 w-4" />{status.canEdit !== true ? 'Cấp quyền sửa' : status.canManage !== true ? 'Cấp quyền quản lý lịch' : 'Kết nối lại Google'}</button>}<button type="button" onClick={() => setConfirmDisconnect(true)} disabled={Boolean(busy)} className={buttonClass}><Unlink className="h-4 w-4" /> Ngắt kết nối</button></>}
      {busy === 'status' && <span className="text-xs text-slate-500 dark:text-slate-400">Đang kiểm tra kết nối…</span>}
      {busy === 'complete' && <span className="text-xs text-slate-500 dark:text-slate-400">Đang hoàn tất kết nối Google…</span>}
    </div>
    {confirmDisconnect && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><p>Ngắt kết nối sẽ gỡ bản sao sự kiện Google trong Life OS, không xóa lịch trên Google và không ảnh hưởng sự kiện bạn tạo trong Life OS.</p><div className="mt-2 flex gap-2"><button type="button" onClick={() => setConfirmDisconnect(false)} className={buttonClass}>Hủy</button><button type="button" onClick={() => void disconnect()} disabled={Boolean(busy)} className={primaryClass}>Xác nhận ngắt</button></div></div>}
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1 text-[11px] leading-5 text-slate-500 dark:text-slate-400"><p className="flex items-start gap-1.5"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />Token được mã hóa; dữ liệu tách theo tài khoản Life OS.</p><a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Chính sách quyền riêng tư</a></div>
    </>}</div>
  </section>;
}
