import { cleanup, fireEvent, render as renderUi, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistant } from './Assistant';
import { getAiStatus, sendAiMessage } from '../lib/ai';

const app = vi.hoisted(() => ({ user: null as any, updateUser: vi.fn() }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: app.user, updateUser: app.updateUser }) }));
vi.mock('../lib/ai', () => ({ getAiStatus: vi.fn(), sendAiMessage: vi.fn() }));

function render(ui: ReactElement) { return renderUi(<MemoryRouter>{ui}</MemoryRouter>); }

beforeEach(() => { vi.resetAllMocks(); app.user = null; app.updateUser.mockResolvedValue(true); vi.mocked(getAiStatus).mockResolvedValue({ configured: true }); });
afterEach(cleanup);

function enterMessage(text: string) { fireEvent.change(screen.getByLabelText('Tin nhắn cho trợ lý AI'), { target: { value: text } }); }

describe('AI assistant', () => {
  it('shows a quick prompt without sending it automatically', async () => {
    render(<Assistant />);
    await screen.findByText('Đã cấu hình Gemini');
    expect(screen.getByRole('button', { name: 'Lập kế hoạch hôm nay' }).closest('form')).toBe(screen.getByLabelText('Tin nhắn cho trợ lý AI').closest('form'));
    fireEvent.click(screen.getByRole('button', { name: 'Lập kế hoạch hôm nay' }));
    expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toContain('3 việc');
    expect(sendAiMessage).not.toHaveBeenCalled();
  });

  it('sends user content and renders the assistant reply', async () => {
    vi.mocked(sendAiMessage).mockResolvedValue('Bắt đầu với việc quan trọng nhất.');
    render(<Assistant />);
    await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Giúp tôi lên kế hoạch');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    expect(await screen.findByText('Bắt đầu với việc quan trọng nhất.')).toBeTruthy();
    expect(sendAiMessage).toHaveBeenCalledWith([{ role: 'user', content: 'Giúp tôi lên kế hoạch' }]);
  });

  it('preserves a failed message and retries without duplicating it', async () => {
    vi.mocked(sendAiMessage).mockRejectedValueOnce(new Error('Không thể kết nối dịch vụ AI.')).mockResolvedValueOnce('Đã thử lại.');
    render(<Assistant />);
    await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Tin nhắn thử');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Tin nhắn thử')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Đã thử lại.')).toBeTruthy();
    expect(vi.mocked(sendAiMessage).mock.calls).toEqual([[ [{ role: 'user', content: 'Tin nhắn thử' }] ], [ [{ role: 'user', content: 'Tin nhắn thử' }] ]]);
  });

  it('shows the API diagnostic instead of hiding it behind a generic error', async () => {
    vi.mocked(getAiStatus).mockRejectedValueOnce(new Error('Không tìm thấy API AI (404). Vui lòng kiểm tra route /api/ai-chat trên Vercel.')).mockResolvedValueOnce({ configured: true });
    render(<Assistant />);
    expect((await screen.findByRole('alert')).textContent).toContain('Không tìm thấy API AI (404)');
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Đã cấu hình Gemini')).toBeTruthy();
  });

  it('disables sending when the server has no AI key', async () => {
    vi.mocked(getAiStatus).mockResolvedValue({ configured: false });
    render(<Assistant />);
    expect((await screen.findByRole('status')).textContent).toContain('GEMINI_API_KEY');
    enterMessage('Không gửi khi chưa cấu hình');
    expect((screen.getByRole('button', { name: 'Gửi tin nhắn' }) as HTMLButtonElement).disabled).toBe(true);
    expect(sendAiMessage).not.toHaveBeenCalled();
  });

  it('links to AI settings and sends saved preferences with new messages', async () => {
    app.user = { settings: { ai: { model: 'gemini-helium', tone: 'professional' } } };
    vi.mocked(sendAiMessage).mockResolvedValue('Phản hồi theo cấu hình.');
    render(<Assistant />);
    await screen.findByText('Đã cấu hình Gemini');
    expect(screen.getByRole('link', { name: 'Cài đặt trợ lý AI' }).getAttribute('href')).toBe('/assistant/settings');
    expect(screen.getByText('Gemini Helium')).toBeTruthy();
    enterMessage('Xin chào'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    await screen.findByText('Phản hồi theo cấu hình.');
    expect(sendAiMessage).toHaveBeenCalledWith([{ role: 'user', content: 'Xin chào' }], expect.objectContaining({ model: 'gemini-helium', tone: 'professional' }));
  });

  it('lets the current account opt in without sending a chat message', async () => {
    app.user = { id: 'user-1', settings: { theme: 'light', language: 'vi', currency: 'VND', fiscalYearStart: 1 } };
    render(<Assistant />);
    await screen.findByText('Đã cấu hình Gemini');
    fireEvent.click(screen.getByRole('button', { name: 'Cho phép AI đọc dữ liệu' }));
    await waitFor(() => expect(app.updateUser).toHaveBeenCalledWith({ settings: { theme: 'light', language: 'vi', currency: 'VND', fiscalYearStart: 1, aiDataAccess: 'all' } }));
    expect(sendAiMessage).not.toHaveBeenCalled();
    expect(screen.getByText(/Nhật ký khóa không được gửi trừ khi/)).toBeTruthy();
  });

  it('uses personal data only when enabled and lets the user pause it for this chat', async () => {
    app.user = { id: 'user-1', settings: { aiDataAccess: 'all' } };
    vi.mocked(sendAiMessage).mockImplementationOnce(async (_history, _preferences, options) => { options?.onContext?.({ categories: ['tasks'], records: 2, scanned: 13, truncated: false, incomplete: false, lockedJournal: 'excluded', unavailable: [] }); return 'Kế hoạch cá nhân.'; }).mockResolvedValueOnce('Không dùng dữ liệu.');
    render(<Assistant />);
    await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Lập kế hoạch'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    expect(await screen.findByText('Kế hoạch cá nhân.')).toBeTruthy();
    expect(sendAiMessage).toHaveBeenCalledWith([{ role: 'user', content: 'Lập kế hoạch' }], undefined, expect.objectContaining({ includePersonalData: true }));
    expect(screen.getByText(/2 bản ghi đã đọc/)).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Dùng dữ liệu cho cuộc trò chuyện này' }));
    enterMessage('Câu riêng tư'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    await screen.findByText('Không dùng dữ liệu.');
    expect(vi.mocked(sendAiMessage).mock.calls[1]).toHaveLength(1);
  });

  it('resets the visible conversation without sending another request', async () => {
    vi.mocked(sendAiMessage).mockResolvedValue('Phản hồi.');
    render(<Assistant />);
    await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Xin chào'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    await screen.findByText('Phản hồi.');
    fireEvent.click(screen.getByRole('button', { name: 'Cuộc trò chuyện mới' }));
    await waitFor(() => expect(screen.queryByText('Xin chào')).toBeNull());
    expect(sendAiMessage).toHaveBeenCalledTimes(1);
  });
});
