import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Settings } from './Settings';
import { exportCloudBackup, importCloudBackup } from '../lib/supabase';
import { downloadBackup } from '../utils/backup';

const invalidateQueries = vi.fn();
const retryProfile = vi.fn();
const user = { id: 'user-1', name: 'Lan', email: 'lan@example.test', avatar: 0, notifications: { email: true, push: true, reminders: true }, settings: { theme: 'light', language: 'vi', currency: 'VND', fiscalYearStart: 1 } };

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user, retryProfile, updateUser: vi.fn(), theme: 'light', toggleTheme: vi.fn(), language: 'vi', setLanguage: vi.fn() }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries }) }));
vi.mock('../lib/supabase', () => ({ exportCloudBackup: vi.fn(), importCloudBackup: vi.fn() }));
vi.mock('../utils/backup', async importOriginal => ({ ...await importOriginal<typeof import('../utils/backup')>(), downloadBackup: vi.fn(() => 'lifeos-backup.json') }));

function dataTab() { render(<MemoryRouter><Settings /></MemoryRouter>); fireEvent.click(screen.getByRole('button', { name: 'Dữ liệu' })); }
function choose(contents: string) { fireEvent.change(screen.getByLabelText('Chọn tệp sao lưu JSON'), { target: { files: [new File([contents], 'backup.json', { type: 'application/json' })] } }); }
const contents = JSON.stringify({ app: 'lifeos', version: 1, data: { notes: [{ id: 'n1', title: 'Ghi chú' }] }, profile: { full_name: 'Lan' } });

beforeEach(() => { vi.clearAllMocks(); invalidateQueries.mockResolvedValue(undefined); retryProfile.mockResolvedValue(undefined); });
afterEach(cleanup);

describe('cloud backup settings', () => {
  it('groups AI configuration under general settings without duplicating the tab', () => {
    render(<MemoryRouter><Settings /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: 'Cài đặt trợ lý AI' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cài đặt' }));
    expect(screen.getByRole('link', { name: 'Cài đặt trợ lý AI' }).getAttribute('href')).toBe('/assistant/settings');
  });

  it('exports a real cloud snapshot and downloads JSON', async () => {
    vi.mocked(exportCloudBackup).mockResolvedValue({ app: 'lifeos', version: 1, data: { notes: [{ id: 'n1', title: 'Ghi chú' }] } });
    dataTab(); fireEvent.click(screen.getByRole('button', { name: 'Xuất dữ liệu (JSON)' }));
    await waitFor(() => expect(downloadBackup).toHaveBeenCalledOnce());
    expect(exportCloudBackup).toHaveBeenCalledOnce();
    expect(screen.getByRole('status').textContent).toContain('1 bản ghi');
  });

  it('previews before import and restores profile only when selected', async () => {
    vi.mocked(importCloudBackup).mockResolvedValue({ inserted: { notes: 1 }, skipped: {}, totalInserted: 1, totalSkipped: 0, profileRestored: true });
    dataTab(); choose(contents);
    await screen.findByText('Xem trước: backup.json');
    expect(importCloudBackup).not.toHaveBeenCalled();
    expect(screen.getByText('Ghi chú: 1')).toBeTruthy();
    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox); fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nhập' }));
    await waitFor(() => expect(importCloudBackup).toHaveBeenCalledOnce());
    expect(importCloudBackup).toHaveBeenCalledWith(expect.objectContaining({ app: 'lifeos', data: { notes: [{ id: 'n1', title: 'Ghi chú' }] } }), true);
    await waitFor(() => expect(retryProfile).toHaveBeenCalledOnce());
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['notes', 'user-1'] });
    expect(screen.getByRole('status').textContent).toContain('Đã nhập 1 bản ghi mới');
  });

  it('shows an invalid file without writing data', async () => {
    dataTab(); choose('{');
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('JSON hợp lệ');
    expect(importCloudBackup).not.toHaveBeenCalled();
  });

  it('keeps the preview after an import failure and supports retry', async () => {
    vi.mocked(importCloudBackup).mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce({ inserted: { notes: 1 }, skipped: {}, totalInserted: 1, totalSkipped: 0, profileRestored: false });
    dataTab(); choose(contents);
    await screen.findByText('Xem trước: backup.json');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nhập' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('Không thể kết nối');
    expect(screen.getByText('Xem trước: backup.json')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(importCloudBackup).toHaveBeenCalledTimes(2));
    expect(importCloudBackup).toHaveBeenLastCalledWith(expect.anything(), false);
    expect(retryProfile).not.toHaveBeenCalled();
    await screen.findByRole('status');
  });
});
