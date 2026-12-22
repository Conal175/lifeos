import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAiStatus, sendAiMessage } from './ai';
import { getSession } from './supabase';

vi.mock('./supabase', () => ({ getSession: vi.fn() }));

beforeEach(() => { vi.resetAllMocks(); vi.stubGlobal('fetch', vi.fn()); });
afterEach(() => vi.unstubAllGlobals());

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('AI client', () => {
  it('reports the server configuration without a secret', async () => {
    vi.mocked(fetch).mockResolvedValue(response({ configured: true }));
    expect(await getAiStatus()).toEqual({ configured: true });
    expect(fetch).toHaveBeenCalledWith('/api/ai-chat', { headers: { Accept: 'application/json' }, cache: 'no-store' });
  });

  it('requires a Supabase session before sending a message', async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    await expect(sendAiMessage([{ role: 'user', content: 'Xin chào' }])).rejects.toThrow('đăng nhập');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends only the last 12 messages and the session bearer token', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    vi.mocked(fetch).mockResolvedValue(response({ reply: '  Xin chào!  ' }));
    const history = Array.from({ length: 15 }, (_, index) => ({ role: 'user' as const, content: String(index) }));
    expect(await sendAiMessage(history)).toBe('Xin chào!');
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('/api/ai-chat');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer session-token');
    expect(JSON.parse(init?.body as string)).toEqual({ messages: history.slice(-12) });
  });

  it('surfaces safe Vietnamese API errors and rejects HTML fallback', async () => {
    vi.mocked(getSession).mockResolvedValue({ access_token: 'session-token' } as any);
    vi.mocked(fetch).mockResolvedValueOnce(response({ error: 'Không thể kết nối.' }, 503)).mockResolvedValueOnce(new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }));
    await expect(sendAiMessage([{ role: 'user', content: 'Xin chào' }])).rejects.toThrow('Không thể kết nối.');
    await expect(getAiStatus()).rejects.toThrow('Không tìm thấy dịch vụ AI');
  });
});
