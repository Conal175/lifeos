import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkAiModel, getAiStatus, requestAiAction, sendAiMessage } from './ai';
import { DEFAULT_AI_PREFERENCES } from '../../shared/ai-settings';
import { getSession } from './supabase';

vi.mock('./supabase', () => ({ getSession: vi.fn() }));

beforeEach(() => { vi.resetAllMocks(); vi.stubGlobal('fetch', vi.fn()); });
afterEach(() => vi.unstubAllGlobals());

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('AI client', () => {
  it('reports the server configuration without a secret', async () => {
    vi.mocked(fetch).mockResolvedValue(response({ configured: true, provider: 'gemini' }));
    expect(await getAiStatus()).toEqual({ configured: true, provider: 'gemini' });
    expect(fetch).toHaveBeenCalledWith('/api/ai-chat', expect.objectContaining({ headers: { Accept: 'application/json' }, cache: 'no-store', signal: expect.any(AbortSignal) }));
  });

  it('requires a Supabase session before sending a message', async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    await expect(sendAiMessage([{ role: 'user', content: 'Xin chào' }])).rejects.toThrow('đăng nhập');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends the full history and long messages with the session bearer token', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    vi.mocked(fetch).mockResolvedValue(response({ reply: '  Xin chào!  ' }));
    const history = Array.from({ length: 25 }, (_, index) => ({ role: index % 2 ? 'assistant' as const : 'user' as const, content: index === 24 ? 'Kế hoạch dài '.repeat(400) : String(index) }));
    expect(await sendAiMessage(history)).toBe('Xin chào!');
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('/api/ai-chat');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer session-token');
    expect(JSON.parse(init?.body as string)).toEqual({ messages: history });
  });

  it('sends validated per-user settings and reports the effective default model', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    vi.mocked(fetch).mockResolvedValueOnce(response({ configured: true, provider: 'gemini', model: 'gemini-3.5-flash-lite' })).mockResolvedValueOnce(response({ reply: 'OK' }));
    expect(await getAiStatus()).toMatchObject({ model: 'gemini-3.5-flash-lite' });
    const settings = { ...DEFAULT_AI_PREFERENCES, model: 'gemini-helium', tone: 'professional' as const };
    expect(await sendAiMessage([{ role: 'user', content: 'Xin chào' }], settings)).toBe('OK');
    expect(JSON.parse(vi.mocked(fetch).mock.calls[1][1]?.body as string)).toEqual({ messages: [{ role: 'user', content: 'Xin chào' }], settings });
  });

  it('requests personal data only when explicitly enabled and reports safe context metadata', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    const context = { categories: ['tasks'], records: 2, scanned: 13, truncated: false, incomplete: false, lockedJournal: 'excluded', unavailable: [] };
    vi.mocked(fetch).mockResolvedValueOnce(response({ reply: 'Kế hoạch', context })).mockResolvedValueOnce(response({ reply: 'Không dùng dữ liệu' }));
    const onContext = vi.fn();
    expect(await sendAiMessage([{ role: 'user', content: 'Kế hoạch' }], undefined, { includePersonalData: true, onContext })).toBe('Kế hoạch');
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]?.body as string)).toEqual({ messages: [{ role: 'user', content: 'Kế hoạch' }], includePersonalData: true });
    expect(onContext).toHaveBeenCalledWith(context);
    await sendAiMessage([{ role: 'user', content: 'Riêng tư' }], undefined, { includePersonalData: false });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[1][1]?.body as string)).toEqual({ messages: [{ role: 'user', content: 'Riêng tư' }] });
  });

  it('requests and normalizes chat operations independently from data access', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    vi.mocked(fetch).mockResolvedValue(response({ reply: 'Xem trước', operations: [{ type: 'task.create', title: 'Việc', unsafe: 'x' }, { type: 'unsafe' }] }));
    const onOperations = vi.fn();
    expect(await sendAiMessage([{ role: 'user', content: 'Tạo công việc' }], undefined, { operations: true, onOperations })).toBe('Xem trước');
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]?.body as string)).toEqual({ messages: [{ role: 'user', content: 'Tạo công việc' }], operations: true });
    expect(onOperations).toHaveBeenCalledWith([{ type: 'task.create', title: 'Việc' }]);
  });

  it('checks a selected model without generating content', async () => {
    vi.mocked(fetch).mockResolvedValue(response({ configured: true, provider: 'gemini', model: 'gemini-helium', diagnostic: { status: 'reachable', generationTested: false, httpStatus: 200 } }));
    expect(await checkAiModel('models/gemini-helium')).toMatchObject({ model: 'gemini-helium', diagnostic: { status: 'reachable', generationTested: false } });
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/ai-chat?diagnostic=1&model=gemini-helium');
    await expect(checkAiModel('https://example.test')).rejects.toThrow('Model Gemini không hợp lệ');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('surfaces safe Vietnamese API errors and rejects HTML fallback', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    vi.mocked(fetch).mockResolvedValueOnce(response({ error: 'Không thể kết nối.' }, 503)).mockResolvedValueOnce(new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }));
    await expect(sendAiMessage([{ role: 'user', content: 'Xin chào' }])).rejects.toThrow('Không thể kết nối.');
    await expect(getAiStatus()).rejects.toThrow('API AI trả trang HTML thay vì JSON (HTTP 200)');
  });

  it('shows safe Gemini diagnostic codes returned by the server', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    vi.mocked(fetch).mockResolvedValue(response({ error: 'Gemini không phản hồi trong thời gian cho phép.', code: 'AI_TIMEOUT' }, 502));
    await expect(sendAiMessage([{ role: 'user', content: 'Xin chào' }])).rejects.toThrow('Mã: AI_TIMEOUT');
  });

  it('distinguishes route, protection and provider errors', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('not found', { status: 404, headers: { 'Content-Type': 'text/plain' } }));
    await expect(getAiStatus()).rejects.toThrow('Không tìm thấy API AI (404)');
    vi.mocked(fetch).mockResolvedValueOnce(new Response('<html>login</html>', { status: 403, headers: { 'Content-Type': 'text/html' } }));
    await expect(getAiStatus()).rejects.toThrow('API AI bị chặn (HTTP 403)');
    vi.mocked(fetch).mockResolvedValueOnce(new Response('<html>server error</html>', { status: 500, headers: { 'Content-Type': 'text/html' } }));
    await expect(getAiStatus()).rejects.toThrow('API AI lỗi máy chủ (HTTP 500)');
    vi.mocked(fetch).mockResolvedValueOnce(new Response('too large', { status: 413, headers: { 'Content-Type': 'text/plain' } }));
    await expect(getAiStatus()).rejects.toThrow('giới hạn vận chuyển');
    vi.mocked(fetch).mockResolvedValueOnce(response({ configured: true, provider: 'other' }));
    await expect(getAiStatus()).rejects.toThrow('API AI chưa dùng Gemini');
  });

  it('reports malformed health data and network failures clearly', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ unexpected: true }));
    await expect(getAiStatus()).rejects.toThrow('API AI trả dữ liệu không hợp lệ');
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(getAiStatus()).rejects.toThrow('Không thể kết nối API AI');
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    vi.mocked(fetch).mockResolvedValueOnce(response(null));
    await expect(sendAiMessage([{ role: 'user', content: 'Xin chào' }])).rejects.toThrow('Trợ lý AI không trả về nội dung hợp lệ');
  });

  it('sends only validated action data and returns a structured preview', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    vi.mocked(fetch).mockResolvedValue(response({ result: { summary: 'Tóm tắt', tasks: [{ title: 'Việc' }] } }));
    const result = await requestAiAction({ action: 'note_tasks', text: 'Đoạn đã chọn', data: [{ label: 'Mục', value: 'Đã chọn' }] }, DEFAULT_AI_PREFERENCES);
    expect(result).toEqual({ summary: 'Tóm tắt', tasks: [{ title: 'Việc' }] });
    const payload = JSON.parse(vi.mocked(fetch).mock.calls[0][1]?.body as string);
    expect(payload).toEqual({ action: 'note_tasks', text: 'Đoạn đã chọn', data: [{ label: 'Mục', value: 'Đã chọn' }], settings: DEFAULT_AI_PREFERENCES });
  });

  it('rejects locked journal and malformed action output without exposing data', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    await expect(requestAiAction({ action: 'journal_reflect', text: 'bí mật', locked: true })).rejects.toThrow('Nhật ký khóa');
    expect(fetch).not.toHaveBeenCalled();
    vi.mocked(fetch).mockResolvedValue(response({ result: { tasks: 'invalid' } }));
    await expect(requestAiAction({ action: 'note_tasks', text: 'x' })).rejects.toThrow('gợi ý hợp lệ');
  });

  it('waits up to 55 seconds for chat including the response body', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
      const stalled = response({});
      vi.spyOn(stalled, 'json').mockImplementation(() => new Promise(() => {}));
      vi.mocked(fetch).mockResolvedValue(stalled);
      const result = sendAiMessage([{ role: 'user', content: 'Xin chào' }]);
      const assertion = expect(result).rejects.toThrow('Mã: AI_CLIENT_TIMEOUT');
      await vi.advanceTimersByTimeAsync(54_999);
      expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await assertion;
      expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('keeps the shorter health timeout and handles a stalled body', async () => {
    vi.useFakeTimers();
    try {
      const stalled = response({});
      vi.spyOn(stalled, 'json').mockImplementation(() => new Promise(() => {}));
      vi.mocked(fetch).mockResolvedValue(stalled);
      const result = getAiStatus();
      const assertion = expect(result).rejects.toThrow('API AI không phản hồi kịp thời');
      await vi.advanceTimersByTimeAsync(10_000);
      await assertion;
    } finally { vi.useRealTimers(); }
  });
});
