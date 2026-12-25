import { act, cleanup, fireEvent, render as renderUi, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistant } from './Assistant';
import { getAiStatus, sendAiMessage } from '../lib/ai';
import { clearAssistantSession } from '../lib/assistant-session';
import { insertData } from '../lib/supabase';

const app = vi.hoisted(() => ({ user: null as any, updateUser: vi.fn() }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: app.user, updateUser: app.updateUser }) }));
vi.mock('../lib/ai', () => ({ getAiStatus: vi.fn(), sendAiMessage: vi.fn() }));
vi.mock('../lib/supabase', async importOriginal => ({ ...await importOriginal<object>(), fetchAiOperationRows: vi.fn(async () => []), fetchUserProfile: vi.fn(async () => ({ id: 'user-1', settings: {} })), getSession: vi.fn(async () => ({ access_token: 'token', user: { id: 'user-1' } })), insertData: vi.fn() }));

function render(ui: ReactElement, initial = '/') { const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); return renderUi(ui, { wrapper: ({ children }) => <QueryClientProvider client={client}><MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter></QueryClientProvider> }); }
function routes() { return <Routes><Route path="/assistant" element={<><Assistant /><Link to="/tasks">Đến trang khác</Link></>} /><Route path="/tasks" element={<><h1>Trang khác</h1><Link to="/assistant">Về trợ lý</Link></>} /></Routes>; }
function leave() { fireEvent.click(screen.getByRole('link', { name: 'Đến trang khác' })); expect(screen.getByRole('heading', { name: 'Trang khác' })).toBeTruthy(); }
function returnToChat() { fireEvent.click(screen.getByRole('link', { name: 'Về trợ lý' })); }
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

beforeEach(() => { vi.resetAllMocks(); clearAssistantSession(); clearAssistantSession('user-1'); clearAssistantSession('user-2'); window.sessionStorage.clear(); app.user = null; app.updateUser.mockResolvedValue(true); vi.mocked(getAiStatus).mockResolvedValue({ configured: true }); });
afterEach(cleanup);

function enterMessage(text: string) { fireEvent.change(screen.getByLabelText('Tin nhắn cho trợ lý AI'), { target: { value: text } }); }

describe('AI assistant', () => {
  it('shows a quick prompt without sending it automatically', async () => {
    render(<Assistant />);
    await screen.findByText('Đã cấu hình Gemini');
    expect(screen.getByRole('button', { name: 'Lập kế hoạch hôm nay' }).closest('form')).toBe(screen.getByLabelText('Tin nhắn cho trợ lý AI').closest('form'));
    fireEvent.click(screen.getByRole('button', { name: 'Lập kế hoạch hôm nay' }));
    expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toContain('3 việc');
    fireEvent.click(screen.getByRole('button', { name: 'Tạo công việc từ kế hoạch' }));
    expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toContain('kế hoạch chúng ta vừa trao đổi');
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

  it('renders assistant Markdown instead of raw formatting characters', async () => {
    vi.mocked(sendAiMessage).mockResolvedValue('### Kế hoạch hôm nay\n- **Việc một**: hoàn thành sớm\n- Việc hai');
    render(<Assistant />);
    await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Tạo công việc giúp tôi');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    expect(await screen.findByText('Việc một')).toBeTruthy();
    expect(screen.getByText('Kế hoạch hôm nay')).toBeTruthy();
    expect(screen.queryByText(/\*\*/)).toBeNull();
  });

  it('allows messages longer than 2,000 characters and keeps the full conversation', async () => {
    vi.mocked(sendAiMessage).mockResolvedValue('Đã nhận.');
    render(<Assistant />); await screen.findByText('Đã cấu hình Gemini');
    const textarea = screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement;
    expect(textarea.maxLength).toBe(-1); expect(screen.queryByText(/Tối đa 2\.000 ký tự/)).toBeNull();
    for (let index = 0; index < 13; index++) {
      const text = index === 12 ? 'Kế hoạch dài '.repeat(400).trim() : `Tin ${index}`;
      enterMessage(text); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
      await waitFor(() => expect(sendAiMessage).toHaveBeenCalledTimes(index + 1));
      await waitFor(() => expect(screen.getAllByText('Đã nhận.')).toHaveLength(index + 1));
    }
    const history = vi.mocked(sendAiMessage).mock.calls[12][0];
    expect(history).toHaveLength(25); expect(history[0].content).toBe('Tin 0'); expect(history[24].content.length).toBeGreaterThan(2000);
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

  it('offers an explicit one-time fast model after a timeout without changing the saved model', async () => {
    app.user = { id: 'user-1', settings: { ai: { model: 'gemini-3.8-flash', thinking: 'high', tone: 'professional' } } };
    vi.mocked(sendAiMessage).mockRejectedValueOnce(new Error('Gemini không phản hồi trong thời gian cho phép (timeout). (Mã: AI_TIMEOUT)')).mockResolvedValueOnce('Phản hồi từ model nhanh.').mockResolvedValueOnce('Tin nhắn mới.');
    render(<Assistant />); await screen.findByText('Đã cấu hình Gemini');
    enterMessage('hi'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    const fast = await screen.findByRole('button', { name: 'Thử với Gemini 3.5 Flash-Lite' });
    expect(screen.getByText(/không thay đổi cài đặt đã lưu/)).toBeTruthy();
    fireEvent.click(fast);
    expect(await screen.findByText('Phản hồi từ model nhanh.')).toBeTruthy();
    expect(screen.getByText('Gemini 3.5 Flash-Lite · chỉ lần này')).toBeTruthy();
    expect(vi.mocked(sendAiMessage).mock.calls.map(call => [call[0], call[1]?.model, call[1]?.thinking])).toEqual([
      [[{ role: 'user', content: 'hi' }], 'gemini-3.8-flash', 'high'],
      [[{ role: 'user', content: 'hi' }], 'gemini-3.5-flash-lite', 'auto'],
    ]);
    expect(vi.mocked(sendAiMessage).mock.calls[1][1]?.tone).toBe('professional');
    expect(app.updateUser).not.toHaveBeenCalled();
    enterMessage('Tin mới'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    expect(await screen.findByText('Tin nhắn mới.')).toBeTruthy();
    expect(vi.mocked(sendAiMessage).mock.calls[2][1]?.model).toBe('gemini-3.8-flash');
    expect(screen.getByText('Gemini 3.8 Flash')).toBeTruthy();
  });

  it('keeps the fast model for a retry and does not offer it for unrelated errors or when already selected', async () => {
    app.user = { id: 'user-1', settings: { ai: { model: 'gemini-3.8-flash' } } };
    vi.mocked(sendAiMessage).mockRejectedValueOnce(new Error('Lỗi khác')).mockRejectedValueOnce(new Error('API AI không phản hồi kịp thời. (Mã: AI_CLIENT_TIMEOUT)')).mockRejectedValueOnce(new Error('Gemini phản hồi quá chậm. (Mã: AI_PROVIDER_TIMEOUT)')).mockResolvedValueOnce('Đã khôi phục.');
    render(<Assistant />); await screen.findByText('Đã cấu hình Gemini');
    enterMessage('hi'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    expect(await screen.findByText('Lỗi khác')).toBeTruthy(); expect(screen.queryByRole('button', { name: 'Thử với Gemini 3.5 Flash-Lite' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Thử với Gemini 3.5 Flash-Lite' }));
    await screen.findByText(/AI_PROVIDER_TIMEOUT/);
    expect(screen.queryByRole('button', { name: 'Thử với Gemini 3.5 Flash-Lite' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Đã khôi phục.')).toBeTruthy();
    expect(vi.mocked(sendAiMessage).mock.calls.map(call => call[1]?.model)).toEqual(['gemini-3.8-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']);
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

  it('keeps a consent error across navigation without losing the draft', async () => {
    app.user = { id: 'user-1', settings: {} }; app.updateUser.mockRejectedValueOnce(new Error('Không thể lưu quyền đọc.'));
    render(routes(), '/assistant'); await screen.findByText('Đã cấu hình Gemini'); enterMessage('Bản nháp riêng tư');
    fireEvent.click(screen.getByRole('button', { name: 'Cho phép AI đọc dữ liệu' })); await screen.findByText('Không thể lưu quyền đọc.'); leave(); returnToChat();
    expect(screen.getByText('Không thể lưu quyền đọc.')).toBeTruthy(); expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('Bản nháp riêng tư');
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

  it('shows editable operations and session history without saving on generation', async () => {
    app.user = { id: 'user-1', settings: {} };
    vi.mocked(sendAiMessage).mockImplementationOnce(async (_history, _preferences, options) => { options?.onOperations?.([{ type: 'task.create', title: 'Soạn báo cáo', steps: ['Thu thập'] }]); return 'Xem trước công việc.'; });
    render(<Assistant />); await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Tạo công việc từ kế hoạch hôm nay'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    expect(await screen.findByText('Xem trước công việc.')).toBeTruthy(); expect(screen.getByRole('region', { name: 'Đề xuất thao tác AI' })).toBeTruthy();
    expect(sendAiMessage).toHaveBeenCalledWith([{ role: 'user', content: 'Tạo công việc từ kế hoạch hôm nay' }], undefined, expect.objectContaining({ operations: true }));
    expect(screen.getByText('Lịch sử thao tác trong phiên')).toBeTruthy(); expect(screen.getByText('Đề xuất #1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy / bỏ qua' })); expect(screen.queryByRole('region', { name: 'Đề xuất thao tác AI' })).toBeNull(); expect(screen.getByText('Đã bỏ qua')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cuộc trò chuyện mới' })); expect(screen.queryByText('Lịch sử thao tác trong phiên')).toBeNull();
  });

  it('keeps plain planning as chat and turns an explicit task request into editable tasks saved only after confirmation', async () => {
    app.user = { id: 'user-1', settings: {} };
    vi.mocked(sendAiMessage).mockImplementationOnce(async (_history, _preferences, options) => { expect(options).toBeUndefined(); return 'Bạn muốn tập trung vào mục tiêu gì?'; }).mockImplementationOnce(async (_history, _preferences, options) => { expect(options?.operations).toBe(true); options?.onOperations?.([{ type: 'task.create', title: 'Ôn từ vựng IELTS', steps: ['Ôn 20 từ'], dueDate: '2026-12-21' }]); return 'Đây là công việc đề xuất; bạn có thể xác nhận để lưu.'; });
    render(<Assistant />); await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Giúp tôi lên kế hoạch'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' })); await screen.findByText('Bạn muốn tập trung vào mục tiêu gì?');
    expect(screen.queryByRole('region', { name: 'Đề xuất thao tác AI' })).toBeNull();
    enterMessage('Tạo công việc từ kế hoạch này'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' })); await screen.findByText('Đây là công việc đề xuất; bạn có thể xác nhận để lưu.');
    expect(screen.getByRole('region', { name: 'Đề xuất thao tác AI' })).toBeTruthy(); expect(screen.getByText(/Có 1 công việc đề xuất/)).toBeTruthy(); expect(insertData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Tiêu đề 1'), { target: { value: 'Ôn IELTS mỗi ngày' } });
    await waitFor(() => expect((screen.getByRole('button', { name: /Xác nhận & lưu/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận & lưu/ }));
    expect(await screen.findByText(/Đã lưu 1 thao tác/)).toBeTruthy(); expect(insertData).toHaveBeenCalledWith('tasks', expect.objectContaining({ title: 'Ôn IELTS mỗi ngày', subtasks: [expect.objectContaining({ title: 'Ôn 20 từ' })] }), true);
  });

  it('keeps history and an unsent draft across route unmounts and stores only the current browser session', async () => {
    app.user = { id: 'user-1', settings: {} };
    vi.mocked(sendAiMessage).mockResolvedValue('Phản hồi đã lưu trong phiên.');
    render(routes(), '/assistant'); await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Tin đầu'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' })); await screen.findByText('Phản hồi đã lưu trong phiên.');
    enterMessage('  Bản nháp\nchưa gửi  '); leave(); returnToChat();
    expect(screen.getByText('Tin đầu')).toBeTruthy(); expect(screen.getByText('Phản hồi đã lưu trong phiên.')).toBeTruthy();
    expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('  Bản nháp\nchưa gửi  ');
    const stored = JSON.parse(window.sessionStorage.getItem('lifeos:assistant:v1:user-1') || '{}');
    expect(stored.state.messages).toEqual([{ role: 'user', content: 'Tin đầu' }, { role: 'assistant', content: 'Phản hồi đã lưu trong phiên.' }]); expect(stored.state.input).toBe('  Bản nháp\nchưa gửi  ');
    expect(window.localStorage.getItem('lifeos:assistant:v1:user-1')).toBeNull(); expect(sendAiMessage).toHaveBeenCalledTimes(1);
  });

  it('keeps a service diagnostic visible while another page is open and rechecks on return', async () => {
    vi.mocked(getAiStatus).mockRejectedValueOnce(new Error('Không tìm thấy API AI (404).')).mockRejectedValueOnce(new Error('Không tìm thấy API AI (404).')).mockResolvedValue({ configured: true });
    render(routes(), '/assistant'); await screen.findByRole('alert'); leave(); returnToChat();
    expect(screen.getByRole('alert').textContent).toContain('404');
    await waitFor(() => expect(getAiStatus).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' })); await screen.findByText('Đã cấu hình Gemini');
  });

  it('preserves chat errors and retry options when navigating away and back', async () => {
    app.user = { id: 'user-1', settings: { ai: { model: 'gemini-3.8-flash' } } };
    vi.mocked(sendAiMessage).mockRejectedValueOnce(new Error('Gemini không phản hồi. (Mã: AI_TIMEOUT)')).mockResolvedValueOnce('Đã thử lại.');
    render(routes(), '/assistant'); await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Tin bị lỗi'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' })); await screen.findByRole('alert');
    enterMessage('Bản nháp sau lỗi'); leave(); returnToChat();
    expect((await screen.findByRole('alert')).textContent).toContain('AI_TIMEOUT'); expect(screen.getByRole('button', { name: 'Thử với Gemini 3.5 Flash-Lite' })).toBeTruthy();
    expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('Bản nháp sau lỗi');
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' })); await screen.findByText('Đã thử lại.');
    expect(vi.mocked(sendAiMessage).mock.calls.map(call => call[0])).toEqual([[{ role: 'user', content: 'Tin bị lỗi' }], [{ role: 'user', content: 'Tin bị lỗi' }]]);
    expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('Bản nháp sau lỗi');
  });

  it('finishes a pending reply while away without overwriting a new draft', async () => {
    const pending = deferred<string>(); vi.mocked(sendAiMessage).mockReturnValueOnce(pending.promise);
    render(routes(), '/assistant'); await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Tin đang chờ'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    enterMessage('Bản nháp trong lúc chờ'); leave(); returnToChat(); expect(screen.getByText('Gemini đang suy nghĩ…')).toBeTruthy(); leave();
    await act(async () => { pending.resolve('Phản hồi sau khi đổi trang.'); }); returnToChat();
    expect(await screen.findByText('Phản hồi sau khi đổi trang.')).toBeTruthy(); expect(screen.getByText('Tin đang chờ')).toBeTruthy();
    expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('Bản nháp trong lúc chờ');
  });

  it('allows an explicit new conversation while loading and ignores stale replies, errors and operations', async () => {
    app.user = { id: 'user-1', settings: { aiDataAccess: 'all' } };
    const old = deferred<string>(); const newer = deferred<string>(); vi.mocked(sendAiMessage).mockReturnValueOnce(old.promise).mockReturnValueOnce(newer.promise);
    render(routes(), '/assistant'); await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Lập kế hoạch hôm nay'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    enterMessage('Bản nháp cũ'); expect((screen.getByRole('button', { name: 'Cuộc trò chuyện mới' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cuộc trò chuyện mới' })); expect(screen.queryByText('Lập kế hoạch hôm nay', { selector: 'div.whitespace-pre-wrap' })).toBeNull(); expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('');
    enterMessage('Tin mới'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    const oldOptions = vi.mocked(sendAiMessage).mock.calls[0][2];
    await act(async () => { oldOptions?.onOperations?.([{ type: 'task.create', title: 'Đề xuất cũ' }]); oldOptions?.onContext?.({ categories: ['tasks'], records: 1, scanned: 1, truncated: false, incomplete: false, lockedJournal: 'excluded', unavailable: [] }); old.reject(new Error('Lỗi từ cuộc trò chuyện cũ.')); });
    expect(screen.queryByText('Đề xuất cũ')).toBeNull(); expect(screen.queryByText('Lỗi từ cuộc trò chuyện cũ.')).toBeNull(); expect(screen.queryByText('Đã dùng dữ liệu Life OS cho phản hồi này')).toBeNull(); expect(screen.getByText('Gemini đang suy nghĩ…')).toBeTruthy();
    await act(async () => { newer.resolve('Phản hồi mới.'); }); expect(await screen.findByText('Phản hồi mới.')).toBeTruthy(); expect(screen.queryByText('Lỗi từ cuộc trò chuyện cũ.')).toBeNull();
    expect(vi.mocked(sendAiMessage).mock.calls[1][0]).toEqual([{ role: 'user', content: 'Tin mới' }]);
  });

  it('ignores an old successful response after resetting and preserves the new conversation', async () => {
    const old = deferred<string>(); vi.mocked(sendAiMessage).mockReturnValueOnce(old.promise);
    render(<Assistant />); await screen.findByText('Đã cấu hình Gemini'); enterMessage('Cũ'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cuộc trò chuyện mới' })); enterMessage('Bản nháp mới');
    await act(async () => { old.resolve('Phản hồi cũ.'); }); expect(screen.queryByText('Phản hồi cũ.')).toBeNull(); expect(screen.queryByText('Cũ')).toBeNull(); expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('Bản nháp mới');
  });

  it('isolates chat sessions for different accounts and restores each account independently', async () => {
    app.user = { id: 'user-1', settings: {} }; vi.mocked(sendAiMessage).mockResolvedValueOnce('Phản hồi tài khoản một.').mockResolvedValueOnce('Phản hồi tài khoản hai.');
    const view = render(<Assistant />); await screen.findByText('Đã cấu hình Gemini');
    enterMessage('Tài khoản một'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' })); await screen.findByText('Phản hồi tài khoản một.'); enterMessage('Bản nháp một');
    app.user = { id: 'user-2', settings: {} }; view.rerender(<Assistant />);
    expect(screen.queryByText('Tài khoản một')).toBeNull(); expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('');
    enterMessage('Tài khoản hai'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' })); await screen.findByText('Phản hồi tài khoản hai.'); enterMessage('Bản nháp hai');
    app.user = { id: 'user-1', settings: {} }; view.rerender(<Assistant />);
    expect(screen.getByText('Phản hồi tài khoản một.')).toBeTruthy(); expect(screen.queryByText('Phản hồi tài khoản hai.')).toBeNull(); expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('Bản nháp một');
    app.user = { id: 'user-2', settings: {} }; view.rerender(<Assistant />); expect(screen.getByText('Phản hồi tài khoản hai.')).toBeTruthy(); expect((screen.getByLabelText('Tin nhắn cho trợ lý AI') as HTMLTextAreaElement).value).toBe('Bản nháp hai');
  });

  it('preserves editable proposals, linked references, selection and sensitive confirmation across routes', async () => {
    app.user = { id: 'user-1', settings: { aiWriteAccess: { finance: true } } };
    vi.mocked(sendAiMessage).mockImplementationOnce(async (_history, _preferences, options) => { options?.onOperations?.([{ type: 'task.create', title: 'Công việc gốc' }, { type: 'event.create', title: 'Lịch liên kết', taskRef: 'Công việc gốc', date: '2026-12-21', start: '09:00', end: '10:00' }, { type: 'transaction.create', kind: 'expense', amount: 120000, category: 'Ăn', date: '2026-12-21' }]); return 'Bản xem trước.'; });
    render(routes(), '/assistant'); await screen.findByText('Đã cấu hình Gemini'); enterMessage('Tạo công việc từ kế hoạch hôm nay'); fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' })); await screen.findByText('Bản xem trước.');
    fireEvent.change(screen.getByLabelText('Tiêu đề 1'), { target: { value: '' } }); leave(); returnToChat();
    fireEvent.change(screen.getByLabelText('Tiêu đề 1'), { target: { value: 'Công việc mới' } }); expect((screen.getByLabelText('Liên kết công việc (tên hoặc ID) 2') as HTMLInputElement).value).toBe('Công việc mới');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn thao tác 2' })); fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn thao tác 3' })); fireEvent.click(screen.getByRole('checkbox', { name: 'Xác nhận riêng thao tác 3' }));
    leave(); returnToChat();
    expect((screen.getByLabelText('Tiêu đề 1') as HTMLInputElement).value).toBe('Công việc mới'); expect((screen.getByLabelText('Liên kết công việc (tên hoặc ID) 2') as HTMLInputElement).value).toBe('Công việc mới'); expect((screen.getByRole('checkbox', { name: 'Chọn thao tác 2' }) as HTMLInputElement).checked).toBe(false); expect((screen.getByRole('checkbox', { name: 'Xác nhận riêng thao tác 3' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cuộc trò chuyện mới' })); expect(screen.queryByRole('region', { name: 'Đề xuất thao tác AI' })).toBeNull(); expect(screen.queryByText('Lịch sử thao tác trong phiên')).toBeNull();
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
