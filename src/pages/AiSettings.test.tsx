import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiSettings } from './AiSettings';
import { checkAiModel, getAiStatus } from '../lib/ai';
import { DEFAULT_AI_PREFERENCES } from '../../shared/ai-settings';

const app = vi.hoisted(() => ({ user: null as any, updateUser: vi.fn() }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: app.user, updateUser: app.updateUser }) }));
vi.mock('../lib/ai', () => ({ getAiStatus: vi.fn(), checkAiModel: vi.fn() }));

const baseUser = { id: 'user-1', name: 'Lan', settings: { theme: 'light', language: 'vi', currency: 'VND', fiscalYearStart: 1 } };
function page() { return render(<MemoryRouter><AiSettings /></MemoryRouter>); }

beforeEach(() => {
  vi.resetAllMocks(); app.user = { ...baseUser, settings: { ...baseUser.settings } }; app.updateUser.mockResolvedValue(true);
  vi.mocked(getAiStatus).mockResolvedValue({ configured: true, provider: 'gemini', model: 'gemini-3.5-flash-lite' });
});
afterEach(cleanup);

describe('AI settings', () => {
  it('offers simple presets and keeps advanced model options collapsed initially', () => {
    page();
    expect(screen.getByText('Model nâng cao & ID tùy chỉnh').closest('details')?.open).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Nhanh & ngắn' }));
    expect((screen.getByRole('radio', { name: 'Thẳng vào vấn đề' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: 'Ngắn' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('Model nâng cao & ID tùy chỉnh').closest('details')?.open).toBe(true);
  });

  it('shows defaults and saves model and customization to the current account', async () => {
    page();
    expect((screen.getByRole('radio', { name: 'Mặc định hệ thống' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('button', { name: 'Lưu cài đặt AI' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Gemini 3.8 Flash' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Chuyên nghiệp' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Chi tiết' }));
    fireEvent.change(screen.getByLabelText('Ngôn ngữ trả lời'), { target: { value: 'en' } });
    fireEvent.change(screen.getByLabelText('Mức suy luận'), { target: { value: 'medium' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Hỏi thêm khi thiếu dữ liệu' }));
    fireEvent.change(screen.getByLabelText('Hướng dẫn riêng cho AI'), { target: { value: 'Ưu tiên ví dụ bằng VND.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cài đặt AI' }));
    await screen.findByText('Đã lưu cài đặt AI cho tài khoản của bạn.');
    expect(app.updateUser).toHaveBeenCalledWith({ settings: { ...baseUser.settings, ai: { model: 'gemini-3.8-flash', tone: 'professional', responseLength: 'detailed', language: 'en', thinking: 'medium', askQuestions: false, useSteps: true, customInstructions: 'Ưu tiên ví dụ bằng VND.' } } });
  });

  it('validates custom model IDs and checks metadata without inference', async () => {
    vi.mocked(checkAiModel).mockResolvedValue({ configured: true, provider: 'gemini', model: 'gemini-4-carbon', diagnostic: { status: 'reachable', generationTested: false, httpStatus: 200 } });
    page(); fireEvent.click(screen.getByRole('radio', { name: 'Model khác' }));
    const input = screen.getByLabelText('ID model Gemini');
    fireEvent.change(input, { target: { value: 'https://example.test' } });
    expect((screen.getByRole('button', { name: 'Lưu cài đặt AI' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Kiểm tra model' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'gemini-3.8-flash' } });
    expect(screen.getByLabelText('ID model Gemini')).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'Model khác' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(input, { target: { value: 'gemini-4-carbon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra model' }));
    expect(await screen.findByText('Model có thể truy cập (metadata). Kiểm tra này không tạo câu trả lời.')).toBeTruthy();
    expect(checkAiModel).toHaveBeenCalledWith('gemini-4-carbon');
    expect((screen.getByRole('button', { name: 'Lưu cài đặt AI' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('restores defaults as an unsaved draft and keeps failed saves editable', async () => {
    app.user = { ...baseUser, settings: { ...baseUser.settings, ai: { ...DEFAULT_AI_PREFERENCES, model: 'gemini-helium' } } };
    app.updateUser.mockRejectedValueOnce(new Error('Failed to fetch'));
    page();
    expect((screen.getByRole('radio', { name: 'Gemini Helium' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Khôi phục mặc định' }));
    expect((screen.getByRole('radio', { name: 'Mặc định hệ thống' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('Có thay đổi chưa lưu')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cài đặt AI' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Không thể kết nối');
    expect((screen.getByRole('radio', { name: 'Mặc định hệ thống' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('button', { name: 'Lưu cài đặt AI' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps data access off by default and saves locked journal only as a separate explicit choice', async () => {
    page();
    const access = screen.getByRole('switch', { name: 'Cho phép AI đọc dữ liệu Life OS' }) as HTMLInputElement;
    const locked = screen.getByRole('switch', { name: 'Bao gồm nhật ký khóa' }) as HTMLInputElement;
    expect(access.checked).toBe(false); expect(locked.checked).toBe(false); expect(locked.disabled).toBe(true);
    fireEvent.click(access);
    expect(locked.disabled).toBe(false); expect(locked.checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cài đặt AI' }));
    await screen.findByText('Đã lưu cài đặt AI cho tài khoản của bạn.');
    expect(app.updateUser).toHaveBeenLastCalledWith({ settings: { ...baseUser.settings, ai: DEFAULT_AI_PREFERENCES, aiDataAccess: 'all' } });
    fireEvent.click(locked);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cài đặt AI' }));
    await waitFor(() => expect(app.updateUser).toHaveBeenLastCalledWith({ settings: { ...baseUser.settings, ai: DEFAULT_AI_PREFERENCES, aiDataAccess: 'all_including_locked' } }));
  });

  it('revokes data access explicitly and preserves it when resetting model preferences', async () => {
    app.user = { ...baseUser, settings: { ...baseUser.settings, aiDataAccess: 'all_including_locked', ai: { ...DEFAULT_AI_PREFERENCES, model: 'gemini-helium' } } };
    page();
    expect((screen.getByRole('switch', { name: 'Bao gồm nhật ký khóa' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Khôi phục mặc định' }));
    expect((screen.getByRole('switch', { name: 'Cho phép AI đọc dữ liệu Life OS' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Cho phép AI đọc dữ liệu Life OS' }));
    expect((screen.getByRole('switch', { name: 'Bao gồm nhật ký khóa' }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cài đặt AI' }));
    await waitFor(() => expect(app.updateUser).toHaveBeenLastCalledWith({ settings: { ...baseUser.settings, ai: DEFAULT_AI_PREFERENCES, aiDataAccess: 'off' } }));
  });

  it('keeps write permissions independent and only enables locked journal when both gates are set', async () => {
    page();
    expect((screen.getByRole('switch', { name: 'Cho phép AI ghi: Công việc' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole('switch', { name: 'Cho phép AI ghi: Ghi chú' })).toBeNull();
    expect((screen.getByRole('switch', { name: 'Cho phép AI ghi: Tài chính' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('switch', { name: 'Cho phép AI ghi: Nhật ký' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('switch', { name: 'Cho phép sửa/xóa nhật ký khóa' }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Cho phép AI ghi: Nhật ký' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Cho phép AI đọc dữ liệu Life OS' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Bao gồm nhật ký khóa' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Cho phép sửa/xóa nhật ký khóa' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Cho phép AI đọc dữ liệu Life OS' }));
    expect((screen.getByRole('switch', { name: 'Cho phép sửa/xóa nhật ký khóa' }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('switch', { name: 'Cho phép AI ghi: Tài chính' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cài đặt AI' }));
    await waitFor(() => expect(app.updateUser).toHaveBeenLastCalledWith({ settings: expect.objectContaining({ aiWriteAccess: expect.objectContaining({ journal: true, finance: true, lockedJournal: false }) }) }));
    expect(app.updateUser.mock.calls.at(-1)?.[0].settings.aiDataAccess ?? 'off').toBe('off');
  });

  it('shows model access errors without claiming inference and links back to chat', async () => {
    vi.mocked(checkAiModel).mockResolvedValue({ configured: true, provider: 'gemini', model: 'gemini-4-neon', diagnostic: { status: 'error', generationTested: false, code: 'AI_PROJECT_ACCESS' } });
    page(); fireEvent.click(screen.getByRole('radio', { name: 'Gemini Neon' }));
    expect(screen.getByText('Model này không có Free tier. Kiểm tra thanh toán và quota trước khi dùng.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra model' }));
    await waitFor(() => expect(screen.getByText(/Mã: AI_PROJECT_ACCESS/)).toBeTruthy());
    expect(screen.getByRole('link', { name: /Trợ lý AI/ }).getAttribute('href')).toBe('/assistant');
  });
});
