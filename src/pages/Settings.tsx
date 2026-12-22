import { useState, useRef, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { Sun, Moon, Globe, DollarSign, Calendar, Upload, Download, AlertTriangle, User, Shield, Bot } from 'lucide-react';
import { DataFeedback } from '../components/DataFeedback';
import { exportCloudBackup, importCloudBackup } from '../lib/supabase';
import { BACKUP_LABELS, BACKUP_TABLES, downloadBackup, readBackupFile, type ParsedBackup } from '../utils/backup';

const avatars = ['👤', '👨', '👩', '🧑', '👨‍💼', '👩‍💼'];
const currencies = ['VND', 'USD', 'EUR', 'JPY', 'CNY', 'KRW'];
const months = ['Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6', 'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'];

export function Settings() {
  const { user, updateUser, retryProfile, theme, toggleTheme, language, setLanguage } = useApp();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'profile' | 'general' | 'data'>('profile');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileRequest = useRef(0);
  const [backupBusy, setBackupBusy] = useState<'export' | 'read' | 'import' | null>(null);
  const [backupError, setBackupError] = useState<unknown>(null);
  const [backupSuccess, setBackupSuccess] = useState('');
  const [preview, setPreview] = useState<ParsedBackup | null>(null);
  const [fileName, setFileName] = useState('');
  const [restoreProfile, setRestoreProfile] = useState(false);
  const [retryAction, setRetryAction] = useState<'export' | 'import' | null>(null);

  // Profile form
  const [name, setName] = useState(user?.name || '');
  const [selectedAvatar, setSelectedAvatar] = useState(user?.avatar || 0);
  const [notifEmail, setNotifEmail] = useState(user?.notifications.email ?? true);
  const [notifPush, setNotifPush] = useState(user?.notifications.push ?? true);
  const [notifReminders, setNotifReminders] = useState(user?.notifications.reminders ?? true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const saveProfile = async () => {
    setSaving(true); setSaveError(null); setSaveSuccess(false);
    try {
      const saved = await updateUser({ name, avatar: selectedAvatar, notifications: { email: notifEmail, push: notifPush, reminders: notifReminders } });
      if (saved) setSaveSuccess(true); else setSaveError('Không thể lưu hồ sơ. Vui lòng thử lại.');
    } catch (error) { setSaveError(error); } finally { setSaving(false); }
  };
  const savePreference = (data: Partial<NonNullable<typeof user>>) => { setSaveError(null); setSaveSuccess(false); updateUser(data).then(saved => { if (saved) setSaveSuccess(true); else setSaveError('Không thể lưu cài đặt. Vui lòng thử lại.'); }).catch(setSaveError); };

  const exportData = async () => {
    if (!user || backupBusy) return;
    setBackupBusy('export'); setBackupError(null); setBackupSuccess(''); setRetryAction(null);
    try {
      const backup = await exportCloudBackup();
      const filename = downloadBackup(backup);
      const count = BACKUP_TABLES.reduce((sum, table) => sum + (backup.data[table]?.length || 0), 0);
      setBackupSuccess(`Đã tải xuống ${filename} (${count.toLocaleString('vi-VN')} bản ghi).`);
    } catch (error) { setBackupError(error); setRetryAction('export'); }
    finally { setBackupBusy(null); }
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || backupBusy) return;
    const request = ++fileRequest.current;
    setPreview(null); setRestoreProfile(false); setFileName(file.name); setBackupBusy('read'); setBackupError(null); setBackupSuccess(''); setRetryAction(null);
    try {
      const parsed = await readBackupFile(file);
      if (request === fileRequest.current) setPreview(parsed);
    } catch (error) { if (request === fileRequest.current) setBackupError(error); }
    finally { if (request === fileRequest.current) setBackupBusy(null); }
  };

  const cancelImport = () => { fileRequest.current++; setPreview(null); setFileName(''); setRestoreProfile(false); setBackupError(null); setRetryAction(null); };

  const confirmImport = async () => {
    if (!preview || !user || backupBusy) return;
    setBackupBusy('import'); setBackupError(null); setBackupSuccess(''); setRetryAction(null);
    try {
      const result = await importCloudBackup(preview.backup, restoreProfile);
      if (result.profileRestored && preview.backup.profile) {
        const profile = preview.backup.profile;
        if (profile.full_name !== undefined) setName(profile.full_name);
        if (profile.avatar !== undefined) setSelectedAvatar(profile.avatar);
        if (profile.notifications?.email !== undefined) setNotifEmail(profile.notifications.email);
        if (profile.notifications?.push !== undefined) setNotifPush(profile.notifications.push);
        if (profile.notifications?.reminders !== undefined) setNotifReminders(profile.notifications.reminders);
      }
      await Promise.allSettled([
        ...BACKUP_TABLES.map(table => queryClient.invalidateQueries({ queryKey: [table, user.id] })),
        ...(result.profileRestored ? [retryProfile()] : []),
      ]);
      const profileMessage = result.profileRestored ? ' Đã khôi phục hồ sơ và cài đặt.' : '';
      setBackupSuccess(`Đã nhập ${result.totalInserted.toLocaleString('vi-VN')} bản ghi mới; bỏ qua ${result.totalSkipped.toLocaleString('vi-VN')} bản ghi đã có.${profileMessage}`);
      setPreview(null); setFileName(''); setRestoreProfile(false);
    } catch (error) { setBackupError(error); setRetryAction('import'); }
    finally { setBackupBusy(null); }
  };

  const handleDelete = () => alert("Để bảo vệ an toàn cho tài khoản, tính năng xóa toàn bộ dữ liệu Cloud tạm thời bị khóa.");

  const tabs = [
    { key: 'profile' as const, label: 'Hồ sơ', icon: User },
    { key: 'general' as const, label: 'Cài đặt', icon: Globe },
    { key: 'data' as const, label: 'Dữ liệu', icon: Shield },
  ];

  return (
    <div className="p-6 space-y-6">
      <DataFeedback mutationError={saveError} />
      {saveSuccess && <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300">Đã lưu thay đổi.</p>}
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">⚙️ Cài đặt & Quản lý</h1>

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-xl p-1 overflow-x-auto" aria-label="Nhóm cài đặt">
        {tabs.map(tab => {
          const Icon = tab.icon;
          return (
            <button key={tab.key} type="button" aria-pressed={activeTab === tab.key} onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${activeTab === tab.key ? 'bg-white dark:bg-gray-700 shadow text-indigo-600 dark:text-indigo-400' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900'}`}>
              <Icon className="w-4 h-4" /> {tab.label}
            </button>
          );
        })}
      </div>

      {/* Profile */}
      {activeTab === 'profile' && (
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border dark:border-gray-700 space-y-6 animate-fadeIn">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Hồ sơ cá nhân</h2>
          <div>
            <label className="block text-sm font-medium mb-2">Avatar</label>
            <div className="flex gap-3">
              {avatars.map((av, i) => (
                <button key={i} onClick={() => setSelectedAvatar(i)}
                  className={`w-14 h-14 text-2xl rounded-xl flex items-center justify-center transition-all ${selectedAvatar === i ? 'bg-indigo-100 dark:bg-indigo-900 ring-2 ring-indigo-500 scale-110' : 'bg-gray-100 dark:bg-gray-700 hover:scale-105'}`}>
                  {av}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Họ tên</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)}
              className="w-full max-w-md px-3 py-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Email</label>
            <input type="email" value={user?.email || ''} disabled
              className="w-full max-w-md px-3 py-2 border dark:border-gray-600 rounded-lg bg-gray-50 dark:bg-gray-700 dark:text-gray-400" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-3">Thông báo</label>
            <div className="space-y-3">
              {[
                { label: '📧 Thông báo Email', val: notifEmail, set: setNotifEmail },
                { label: '🔔 Thông báo Push', val: notifPush, set: setNotifPush },
                { label: '⏰ Nhắc nhở', val: notifReminders, set: setNotifReminders },
              ].map(item => (
                <label key={item.label} className="flex items-center justify-between max-w-md cursor-pointer">
                  <span className="text-sm text-gray-700 dark:text-gray-300">{item.label}</span>
                  <div className={`relative w-11 h-6 rounded-full transition-colors ${item.val ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-600'}`}
                    onClick={() => item.set(!item.val)}>
                    <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${item.val ? 'translate-x-5.5' : 'translate-x-0.5'}`} />
                  </div>
                </label>
              ))}
            </div>
          </div>
          <button onClick={saveProfile} disabled={saving} className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-lg font-medium transition-colors disabled:opacity-50">
            Lưu thay đổi
          </button>
        </div>
      )}

      {/* General Settings */}
      {activeTab === 'general' && (
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border dark:border-gray-700 space-y-6 animate-fadeIn">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Cài đặt chung</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Giao diện, ngôn ngữ và tiền tệ của ứng dụng.</p>
          <div className="flex items-center justify-between max-w-md">
            <div className="flex items-center gap-3">
              {theme === 'light' ? <Sun className="w-5 h-5 text-yellow-500" /> : <Moon className="w-5 h-5 text-blue-400" />}
              <span className="text-sm font-medium text-gray-900 dark:text-white">Giao diện {theme === 'light' ? 'Sáng' : 'Tối'}</span>
            </div>
            <button onClick={toggleTheme}
              className={`relative w-14 h-7 rounded-full transition-colors ${theme === 'dark' ? 'bg-indigo-600' : 'bg-gray-300'}`}>
              <div className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform ${theme === 'dark' ? 'translate-x-7' : 'translate-x-0.5'}`} />
            </button>
          </div>
          <div className="max-w-md">
            <label className="block text-sm font-medium mb-1 flex items-center gap-2">
              <Globe className="w-4 h-4" /> Ngôn ngữ
            </label>
            <div className="flex gap-2">
              {[
                { code: 'vi' as const, label: '🇻🇳 Tiếng Việt' },
                { code: 'en' as const, label: '🇺🇸 English' },
                { code: 'zh' as const, label: '🇨🇳 中文' },
              ].map(l => (
                <button key={l.code} onClick={() => setLanguage(l.code)}
                  className={`px-4 py-2 rounded-lg text-sm transition-colors ${language === l.code ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 hover:bg-gray-200'}`}>
                  {l.label}
                </button>
              ))}
            </div>
          </div>
          <div className="max-w-md">
            <label className="block text-sm font-medium mb-1 flex items-center gap-2">
              <DollarSign className="w-4 h-4" /> Tiền tệ
            </label>
            <select value={user?.settings.currency || 'VND'}
              onChange={e => savePreference({ settings: { ...user!.settings, currency: e.target.value } })}
              className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white">
              {currencies.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="max-w-md">
            <label className="block text-sm font-medium mb-1 flex items-center gap-2">
              <Calendar className="w-4 h-4" /> Tháng bắt đầu năm tài chính
            </label>
            <select value={user?.settings.fiscalYearStart || 1}
              onChange={e => savePreference({ settings: { ...user!.settings, fiscalYearStart: parseInt(e.target.value) } })}
              className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white">
              {months.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
            </select>
          </div>
          <div className="max-w-md rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 dark:border-indigo-800 dark:bg-indigo-950/25"><Link to="/assistant/settings" className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"><Bot className="h-4 w-4" /> Cài đặt trợ lý AI</Link><p className="mt-1 text-xs text-gray-600 dark:text-gray-400">Model và phong cách AI được quản lý riêng trong trang trợ lý.</p></div>
        </div>
      )}

      {/* Data Management */}
      {activeTab === 'data' && (
        <div className="space-y-4 animate-fadeIn">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border dark:border-gray-700 space-y-4">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">📦 Lưu trữ & Sao lưu</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">Xuất toàn bộ dữ liệu Supabase của tài khoản hiện tại ra JSON hoặc nhập bản sao lưu. Nhập chỉ thêm bản ghi mới, không ghi đè bản ghi đã có.</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">Tệp có thể chứa thông tin cá nhân; hãy lưu ở nơi an toàn. Giới hạn 10 MB. Tệp đính kèm và âm thanh chỉ được lưu dưới dạng đường dẫn/giá trị hiện có, không tải kèm tệp gốc.</p>
            <div className="flex flex-wrap gap-3">
              <button onClick={exportData} disabled={!!backupBusy || !user}
                className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg transition-colors disabled:opacity-50">
                <Download className="w-5 h-5" /> {backupBusy === 'export' ? 'Đang xuất…' : 'Xuất dữ liệu (JSON)'}
              </button>
              <button onClick={() => fileInputRef.current?.click()} disabled={!!backupBusy || !user}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg transition-colors disabled:opacity-50">
                <Upload className="w-5 h-5" /> {backupBusy === 'read' ? 'Đang kiểm tra tệp…' : 'Nhập dữ liệu'}
              </button>
              <input ref={fileInputRef} type="file" accept=".json,application/json" aria-label="Chọn tệp sao lưu JSON" onChange={handleImport} disabled={!!backupBusy || !user} className="hidden" />
            </div>
            <DataFeedback mutationError={backupError} />
            {retryAction && <button type="button" onClick={retryAction === 'export' ? exportData : confirmImport} disabled={!!backupBusy} className="text-sm font-semibold text-indigo-600 hover:underline disabled:opacity-50 dark:text-indigo-400">Thử lại</button>}
            {backupSuccess && <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300">{backupSuccess}</p>}
            {preview && <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-800 dark:bg-indigo-900/20" aria-label="Xem trước bản sao lưu">
              <h3 className="font-semibold text-gray-900 dark:text-white">Xem trước: {fileName}</h3>
              <p className="text-sm text-gray-700 dark:text-gray-300">{preview.total.toLocaleString('vi-VN')} bản ghi trong tệp. Các bản ghi có cùng ID trong tài khoản hiện tại sẽ được bỏ qua.</p>
              <ul className="grid gap-1 text-sm text-gray-700 dark:text-gray-300 sm:grid-cols-2">
                {BACKUP_TABLES.filter(table => preview.counts[table] !== undefined).map(table => <li key={table}>{BACKUP_LABELS[table]}: {preview.counts[table]?.toLocaleString('vi-VN')}</li>)}
              </ul>
              {preview.warnings.map(warning => <p key={warning} className="text-sm text-amber-700 dark:text-amber-300">{warning}</p>)}
              {preview.backup.profile && <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300"><input type="checkbox" checked={restoreProfile} onChange={e => setRestoreProfile(e.target.checked)} disabled={!!backupBusy} className="mt-1" /><span>Khôi phục hồ sơ và cài đặt trong tệp (thay các trường có trong bản sao lưu; không thay email hoặc tài khoản).</span></label>}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={confirmImport} disabled={!!backupBusy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">{backupBusy === 'import' ? 'Đang nhập…' : 'Xác nhận nhập'}</button>
                <button type="button" onClick={cancelImport} disabled={!!backupBusy} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-white disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">Hủy</button>
              </div>
            </div>}
          </div>

          <div className="bg-red-50 dark:bg-red-900/10 rounded-xl p-6 border border-red-200 dark:border-red-800 space-y-4">
            <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
              <AlertTriangle className="w-5 h-5" />
              <h2 className="text-lg font-semibold">Vùng nguy hiểm</h2>
            </div>
            <p className="text-sm text-red-600 dark:text-red-400">Xóa vĩnh viễn toàn bộ dữ liệu. Hành động không thể hoàn tác!</p>
            <button onClick={handleDelete}
              className={`px-4 py-2 rounded-lg font-medium transition-colors bg-red-600 hover:bg-red-700 text-white`}>
              🗑️ Xóa toàn bộ dữ liệu
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
