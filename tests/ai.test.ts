// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { handleAiRequest, processAiRequest, type AiEnvironment, type AiFetcher } from '../server/ai';
import type { IncomingMessage, ServerResponse } from 'node:http';

const env: AiEnvironment = { GEMINI_API_KEY: 'provider-secret', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'public-anon', AI_MODEL: 'test-model' };
const headers = { authorization: 'Bearer user-token' };
const messages = [{ role: 'user', content: 'Giúp tôi lập kế hoạch hôm nay.' }];

function provider(user = 'user-1', reply = 'Bạn có thể bắt đầu với ba việc quan trọng.') {
  return vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user')
    ? new Response(JSON.stringify({ id: user }), { status: 200 })
    : new Response(JSON.stringify(String(input).includes(':generateContent') ? { candidates: [{ content: { parts: [{ text: reply }] } }] } : { choices: [{ message: { content: reply } }] }), { status: 200 }));
}

function post(body: unknown = { messages }, overrides: AiEnvironment = {}) {
  return { method: 'POST', headers, body, env: { ...env, ...overrides } };
}

function contextFetcher(user: string, access: unknown = 'all', failure?: string) {
  return vi.fn<AiFetcher>(async input => {
    const target = new URL(String(input));
    if (target.pathname.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: user }));
    if (target.pathname.startsWith('/rest/v1/')) {
      const table = target.pathname.split('/').pop()!;
      if (table === failure) return new Response('{}', { status: 500 });
      if (table === 'profiles') return new Response(JSON.stringify([{ id: user, full_name: 'Lan', settings: { aiDataAccess: access } }]));
      if (table === 'tasks') return new Response(JSON.stringify([{ id: 'task', user_id: user, title: 'Dữ liệu riêng của Lan', status: 'todo' }]));
      if (table === 'journal') return new Response(JSON.stringify([{ id: 'journal', user_id: user, content: 'Nhật ký mở', is_private: false }]));
      return new Response('[]');
    }
    return new Response(JSON.stringify(target.pathname.endsWith(':generateContent') ? { candidates: [{ content: { parts: [{ text: 'Kế hoạch từ dữ liệu.' }] } }] } : { choices: [{ message: { content: 'Kế hoạch từ dữ liệu.' } }] }));
  });
}

describe('AI API', () => {
  it('reports configuration without exposing secrets', async () => {
    expect(await processAiRequest({ method: 'GET' }, env)).toEqual({ status: 200, body: { configured: true, provider: 'gemini', model: 'test-model' }, headers: undefined });
    expect(await processAiRequest({ method: 'GET' }, { AI_API_KEY: 'unrelated-provider-key' })).toEqual({ status: 200, body: { configured: false, provider: 'gemini' }, headers: undefined });
    expect(await processAiRequest({ method: 'GET' }, {})).toEqual({ status: 200, body: { configured: false, provider: 'gemini' }, headers: undefined });
  });

  it('rejects unauthenticated and unsupported requests', async () => {
    const fetcher = provider();
    expect((await processAiRequest({ method: 'POST', body: { messages } }, env, fetcher)).status).toBe(401);
    expect((await processAiRequest({ method: 'DELETE' }, env, fetcher)).status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('validates roles, nonempty content and the final role without limiting chat history or message length', async () => {
    const fetcher = provider('long-history-user');
    for (const body of [{}, { messages: [] }, { messages: [{ role: 'system', content: 'x' }] }, { messages: [{ role: 'user', content: ' ' }] }, { messages: [{ role: 'assistant', content: 'x' }] }]) {
      const result = await processAiRequest({ method: 'POST', headers, body }, env, fetcher);
      expect(result.status).toBe(400);
      expect(result.body.error).not.toContain('Tối đa');
    }
    expect(fetcher).not.toHaveBeenCalled();
    const history = Array.from({ length: 25 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: index === 24 ? 'Kế hoạch dài '.repeat(400).trim() : String(index) }));
    const result = await processAiRequest({ method: 'POST', headers, body: { messages: history } }, env, fetcher);
    expect(result.status).toBe(200);
    const payload = JSON.parse(fetcher.mock.calls[1][1]?.body as string);
    expect(payload.contents).toEqual(history.map(item => ({ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: item.content }] })));
  });

  it('rejects an expired Supabase session before calling the provider', async () => {
    const fetcher = vi.fn<AiFetcher>(async () => new Response('{}', { status: 401 }));
    const request = post();
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(401);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not call the provider when the AI key is absent', async () => {
    const fetcher = provider();
    const request = post({ messages }, { GEMINI_API_KEY: '', AI_API_KEY: '' });
    const result = await processAiRequest(request, request.env, fetcher);
    expect(result.status).toBe(503);
    expect(result.body.code).toBe('AI_NOT_CONFIGURED');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('uses a server-side key and sends only the supplied chat messages', async () => {
    const fetcher = provider('success-user', '  Phản hồi thử nghiệm.  ');
    const request = post({ messages, userData: 'must-not-be-forwarded' });
    const result = await processAiRequest(request, request.env, fetcher);
    expect(result).toEqual({ status: 200, body: { reply: 'Phản hồi thử nghiệm.' }, headers: undefined });
    const [url, init] = fetcher.mock.calls[1];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('provider-secret');
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
    const payload = JSON.parse(init?.body as string);
    expect(payload.generationConfig.maxOutputTokens).toBe(2048);
    expect(payload.systemInstruction.parts[0].text).toContain('Life OS');
    expect(payload.contents).toEqual([{ role: 'user', parts: [{ text: messages[0].content }] }]);
    expect(JSON.stringify(payload)).not.toContain('must-not-be-forwarded');
    expect(JSON.stringify(result)).not.toContain('provider-secret');
  });

  it('returns long chat replies without silently truncating them', async () => {
    const reply = 'Phản hồi dài '.repeat(1500).trim();
    const fetcher = provider('long-reply-user', reply);
    const request = post();
    expect((await processAiRequest(request, request.env, fetcher)).body.reply).toBe(reply);
  });

  it('loads saved account consent and sends sanitized personal context only for opted-in chat', async () => {
    const fetcher = contextFetcher('context-user');
    const request = post({ messages, includePersonalData: true, userData: 'forged-data' });
    const result = await processAiRequest(request, request.env, fetcher);
    expect(result).toMatchObject({ status: 200, body: { reply: 'Kế hoạch từ dữ liệu.', context: { records: 2, lockedJournal: 'excluded' } } });
    const providerCall = fetcher.mock.calls.find(([input]) => String(input).includes(':generateContent'))!;
    const payload = JSON.parse(providerCall[1]?.body as string);
    expect(payload.contents[0].parts).toHaveLength(2);
    expect(payload.contents[0].parts[0].text).toContain('Dữ liệu riêng của Lan');
    expect(payload.contents[0].parts[0].text).toContain('Nhật ký mở');
    expect(payload.contents[0].parts[0].text).not.toContain('user_id');
    expect(payload.contents[0].parts[1].text).toBe(messages[0].content);
    expect(JSON.stringify(payload)).not.toContain('forged-data');
    expect(JSON.stringify(result)).not.toContain('Dữ liệu riêng');
  });

  it('does not trust a client consent flag and never calls Gemini on context errors', async () => {
    const off = contextFetcher('context-off-user', 'off');
    const request = post({ messages, includePersonalData: true, settings: { aiDataAccess: 'all' } });
    expect(await processAiRequest(request, request.env, off)).toMatchObject({ status: 403, body: { code: 'AI_DATA_ACCESS_REQUIRED' } });
    expect(off.mock.calls.some(([input]) => String(input).includes(':generateContent'))).toBe(false);
    const failed = contextFetcher('context-failure-user', 'all', 'tasks');
    expect(await processAiRequest(request, request.env, failed)).toMatchObject({ status: 503, body: { code: 'AI_CONTEXT_UNAVAILABLE' } });
    expect(failed.mock.calls.some(([input]) => String(input).includes(':generateContent'))).toBe(false);
  });

  it('does not attach personal data to selected actions or when the chat flag is absent', async () => {
    const actionFetcher = contextFetcher('context-action-user');
    const action = post({ action: 'note_summary', text: 'Nội dung', includePersonalData: true });
    expect(await processAiRequest(action, action.env, actionFetcher)).toMatchObject({ status: 400, body: { code: 'AI_ACTION_INVALID' } });
    expect(actionFetcher).not.toHaveBeenCalled();
    const chatFetcher = contextFetcher('context-absent-user');
    const chat = post({ messages });
    expect((await processAiRequest(chat, chat.env, chatFetcher)).status).toBe(200);
    expect(chatFetcher.mock.calls.some(([input]) => String(input).includes('/rest/v1/'))).toBe(false);
    const invalid = post({ messages, includePersonalData: 'true' });
    expect(await processAiRequest(invalid, invalid.env, chatFetcher)).toMatchObject({ status: 400, body: { code: 'AI_DATA_ACCESS_INVALID' } });
  });

  it('attaches context only to the latest user message for a compatible provider', async () => {
    const fetcher = contextFetcher('context-proxy-user');
    const history = [{ role: 'user', content: 'Xin chào' }, { role: 'assistant', content: 'Chào bạn' }, { role: 'user', content: 'Lập kế hoạch' }];
    const request = post({ messages: history, includePersonalData: true }, { AI_API_URL: 'https://ai.example.test/v1/chat/completions' });
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(200);
    const providerCall = fetcher.mock.calls.find(([input]) => String(input).includes('ai.example.test'))!;
    const payload = JSON.parse(providerCall[1]?.body as string);
    expect(payload.messages[1].content).toBe('Xin chào'); expect(payload.messages[2].content).toBe('Chào bạn');
    expect(payload.messages[3].content).toContain('Dữ liệu riêng của Lan'); expect(payload.messages[3].content).toContain('CÂU HỎI HIỆN TẠI:\nLập kế hoạch');
  });

  it('returns structured chat operations and never forwards client-supplied mutations', async () => {
    const fetcher = provider('operations-user', JSON.stringify({ reply: 'Xem trước', operations: [{ type: 'task.create', title: 'Việc', unsafe: 'x' }, { type: 'event.create', title: 'Lịch', date: '2026-12-21', allDay: true }] }));
    const request = post({ messages, operations: true, operationsData: 'do-not-forward' });
    const result = await processAiRequest(request, request.env, fetcher);
    expect(result.status).toBe(200); expect(result.body).toEqual({ reply: 'Xem trước', operations: [{ type: 'task.create', title: 'Việc' }, { type: 'event.create', title: 'Lịch', date: '2026-12-21', allDay: true }] });
    const payload = JSON.parse(fetcher.mock.calls[1][1]?.body as string);
    expect(payload.generationConfig.maxOutputTokens).toBe(8192); expect(payload.generationConfig.responseMimeType).toBe('application/json'); expect(payload.generationConfig.responseSchema.properties.operations.items.properties.type.enum).toContain('task.create');
    expect(payload.systemInstruction.parts[0].text).toContain('Asia/Ho_Chi_Minh'); expect(payload.systemInstruction.parts[0].text).toContain('luôn đề xuất task.create'); expect(JSON.stringify(payload)).not.toContain('do-not-forward');
  });

  it('rejects invalid operation flags and degrades malformed provider output without saving', async () => {
    const fetcher = provider('operations-invalid-user', 'plain text');
    expect((await processAiRequest(post({ messages, operations: 'true' }), env, fetcher)).status).toBe(400);
    const prose = await processAiRequest(post({ messages, operations: true }), env, fetcher);
    expect(prose).toMatchObject({ status: 200, body: { reply: 'plain text', operations: [] } });
    const broken = provider('operations-broken-user', JSON.stringify({ reply: 'Xem trước', operations: [{ type: 'delete_all' }] }));
    expect(await processAiRequest(post({ messages, operations: true }), env, broken)).toMatchObject({ status: 200, body: { reply: 'Xem trước', operations: [] } });
    const truncated = provider('operations-truncated-user', '{"reply":"Nửa câu","operations":[{"type":"task.cre');
    expect(await processAiRequest(post({ messages, operations: true }), env, truncated)).toMatchObject({ status: 200, body: { reply: 'Nửa câu', operations: [] } });
  });

  it('defaults to the low-latency Gemini Flash-Lite model and ignores unrelated provider keys', async () => {
    const fetcher = provider('gemini-default-user');
    const request = post({ messages }, { GEMINI_API_KEY: 'gemini-key', AI_API_KEY: 'legacy-key', AI_MODEL: '' });
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(200);
    const [url, init] = fetcher.mock.calls[1];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('gemini-key');
    expect(JSON.parse(init?.body as string).generationConfig).toEqual({ maxOutputTokens: 2048 });
  });

  it('applies per-user model and customization settings without forwarding other data', async () => {
    const fetcher = provider('preferences-user');
    const settings = { model: 'gemini-helium', tone: 'professional', responseLength: 'detailed', language: 'en', thinking: 'medium', askQuestions: false, useSteps: false, customInstructions: 'Prefer VND examples.' };
    const request = post({ messages, settings, userData: 'must-not-be-forwarded' }, { AI_MODEL: '' });
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(200);
    const [url, init] = fetcher.mock.calls[1];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent');
    const payload = JSON.parse(init?.body as string);
    expect(payload.generationConfig).toEqual({ maxOutputTokens: 3072, thinkingConfig: { thinkingLevel: 'medium' } });
    expect(payload.systemInstruction.parts[0].text).toContain('Reply in English.');
    expect(payload.systemInstruction.parts[0].text).toContain('Prefer VND examples.');
    expect(payload.systemInstruction.parts[0].text).toContain('Không bịa số liệu cá nhân');
    expect(payload.systemInstruction.parts[0].text).toContain('Không bắt buộc dùng danh sách bước');
    expect(JSON.stringify(payload)).not.toContain('must-not-be-forwarded');
  });

  it('validates user settings before authentication and rejects unsupported combinations', async () => {
    const fetcher = provider('invalid-settings-user');
    for (const settings of [{ model: 'https://example.test/model' }, { tone: 'unknown' }, { customInstructions: 'a'.repeat(1001) }, { model: 'gemini-3.8-flash', thinking: 'minimal' }]) {
      const request = post({ messages, settings });
      expect((await processAiRequest(request, request.env, fetcher)).body.code).toBe('AI_SETTINGS_INVALID');
    }
    expect(fetcher).not.toHaveBeenCalled();
    const request = post({ messages, settings: { model: 'default', thinking: 'minimal' } }, { AI_MODEL: 'gemini-3.8-flash' });
    expect((await processAiRequest(request, request.env, fetcher)).body.code).toBe('AI_SETTINGS_INVALID');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('rescues an explicitly selected model that hangs with the fast model and a note', async () => {
    const fetcher = vi.fn<AiFetcher>(async (input) => {
      if (String(input).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'explicit-timeout-user' }));
      if (String(input).includes('gemini-3.6-flash')) throw new DOMException('aborted', 'AbortError');
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Trả lời nhanh.' }] } }] }));
    });
    const request = post({ messages, settings: { model: 'gemini-3.6-flash' } }, { AI_MODEL: '' });
    const result = await processAiRequest(request, request.env, fetcher);
    expect(result.status).toBe(200);
    expect(result.body.reply).toContain('Trả lời nhanh.');
    expect(result.body.reply).toContain('Gemini 3.5 Flash-Lite');
    expect(result.body.reply).toContain('Gemini 3.6 Flash');
    expect(fetcher).toHaveBeenCalledTimes(3); // auth + ONE attempt on the chosen model + fast rescue
    expect(String(fetcher.mock.calls[1][0])).toContain('gemini-3.6-flash');
    expect(String(fetcher.mock.calls[2][0])).toContain('gemini-3.5-flash-lite');
  });

  it('keeps an explicitly selected model for fast failures instead of swapping models', async () => {
    const fetcher = vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user')
      ? new Response(JSON.stringify({ id: 'explicit-503-user' }))
      : new Response('{}', { status: 503 }));
    const request = post({ messages, settings: { model: 'gemini-3.6-flash' } }, { AI_MODEL: '' });
    expect((await processAiRequest(request, request.env, fetcher)).body.code).toBe('AI_UNAVAILABLE');
    expect(fetcher).toHaveBeenCalledTimes(3); // auth + two attempts on the chosen model
    expect(fetcher.mock.calls.slice(1).every(([url]) => String(url).includes('gemini-3.6-flash'))).toBe(true);
  });

  it('honors an explicitly configured Gemini 3.8 model when it succeeds', async () => {
    const fetcher = provider('gemini-explicit-user');
    const request = post({ messages }, { AI_MODEL: 'gemini-3.8-flash' });
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    expect(JSON.parse(fetcher.mock.calls[1][1]?.body as string).generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });

  it('maps assistant history to the native model role and supports Gemini 2.5 thinking', async () => {
    const fetcher = provider('history-user');
    const history = [{ role: 'user', content: 'Xin chào' }, { role: 'assistant', content: 'Tôi có thể giúp gì?' }, { role: 'user', content: 'Lập kế hoạch' }];
    const request = post({ messages: history }, { AI_MODEL: 'gemini-2.5-flash' });
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(200);
    const payload = JSON.parse(fetcher.mock.calls[1][1]?.body as string);
    expect(payload.contents.map((item: { role: string }) => item.role)).toEqual(['user', 'model', 'user']);
    expect(payload.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 1024 });
  });

  it('supports a custom HTTPS Chat Completions endpoint and rejects an insecure one', async () => {
    const fetcher = provider('endpoint-user');
    const request = post({ messages }, { AI_API_URL: 'https://ai.example.test/v1/chat/completions' });
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(200);
    expect(fetcher.mock.calls[1][0]).toBe('https://ai.example.test/v1/chat/completions');
    expect((fetcher.mock.calls[1][1]?.headers as Record<string, string>).Authorization).toBe('Bearer provider-secret');
    expect(JSON.parse(fetcher.mock.calls[1][1]?.body as string).model).toBe('test-model');
    const badRequest = post({ messages }, { AI_API_URL: 'http://ai.example.test/chat' });
    expect((await processAiRequest(badRequest, badRequest.env, fetcher)).body.code).toBe('AI_URL_INVALID');
    const openAiRequest = post({ messages }, { AI_API_URL: 'https://api.openai.com/v1/chat/completions' });
    expect((await processAiRequest(openAiRequest, openAiRequest.env, fetcher)).body.code).toBe('AI_URL_INVALID');
  });

  it('explains Gemini key and model errors without exposing provider details', async () => {
    for (const [status, code] of [[401, 'AI_AUTH_FAILED'], [403, 'AI_PERMISSION_DENIED'], [404, 'AI_MODEL_UNAVAILABLE']] as const) {
      const fetcher = vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: `error-${status}` }), { status: 200 }) : new Response('provider-secret', { status }));
      const request = post();
      const result = await processAiRequest(request, request.env, fetcher);
      expect(result.body.code).toBe(code);
      expect(JSON.stringify(result)).not.toContain('provider-secret');
    }
  });

  it('maps Gemini project, billing and request failures without exposing provider text', async () => {
    for (const [status, body, code] of [
      [400, { error: { status: 'FAILED_PRECONDITION', message: 'provider-secret free tier unavailable' } }, 'AI_PROJECT_ACCESS'],
      [400, { error: { status: 'INVALID_ARGUMENT', message: 'provider-secret unsupported field' } }, 'AI_INVALID_REQUEST'],
      [402, { error: { status: 'PAYMENT_REQUIRED', message: 'provider-secret' } }, 'AI_BILLING_REQUIRED'],
      [403, { error: { status: 'PERMISSION_DENIED', message: 'provider-secret FREE_TIER_VERIFICATION_REQUIRED' } }, 'AI_PROJECT_VERIFICATION'],
      [403, { error: { status: 'PERMISSION_DENIED', message: 'provider-secret API key not valid' } }, 'AI_AUTH_FAILED'],
      [403, { error: { status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }], message: 'provider-secret' } }, 'AI_SERVICE_DISABLED'],
    ] as const) {
      const fetcher = vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: `failure-${status}-${code}` }), { status: 200 }) : new Response(JSON.stringify(body), { status }));
      const request = post();
      const result = await processAiRequest(request, request.env, fetcher);
      expect(result.body.code).toBe(code);
      expect(JSON.stringify(result)).not.toContain('provider-secret');
    }
  });

  it('explains provider context limits without confusing them with application chat limits', async () => {
    for (const [index, status] of [400, 413].entries()) {
      const fetcher = vi.fn<AiFetcher>(async input => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: `context-limit-${index}` })) : new Response(JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'provider-secret: input token count exceeds the maximum context window' } }), { status }));
      const request = post();
      const result = await processAiRequest(request, request.env, fetcher);
      expect(result.body).toMatchObject({ code: 'AI_CONTEXT_LENGTH', error: expect.stringContaining('giới hạn ngữ cảnh') });
      expect(JSON.stringify(result)).not.toContain('provider-secret');
    }
  });

  it('distinguishes DNS failures, timeout and malformed successful responses', async () => {
    const network = vi.fn<AiFetcher>(async (input) => {
      if (String(input).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'network-user' }), { status: 200 });
      throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
    });
    const request = post();
    const result = await processAiRequest(request, request.env, network);
    expect(result.status).toBe(502);
    expect(result.body.code).toBe('AI_NETWORK_ERROR');
    expect(result.body.error).toContain('ENOTFOUND');
    expect(network).toHaveBeenCalledTimes(3);
    const timeout = vi.fn<AiFetcher>(async (input) => {
      if (String(input).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'timeout-user' }), { status: 200 });
      throw new DOMException('aborted', 'AbortError');
    });
    expect((await processAiRequest(request, request.env, timeout)).body.code).toBe('AI_TIMEOUT');
    const malformed = vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: 'malformed-user' }), { status: 200 }) : new Response('<html>provider-secret</html>', { status: 200 }));
    const invalid = await processAiRequest(request, request.env, malformed);
    expect(invalid.body.code).toBe('AI_INVALID_RESPONSE');
    expect(JSON.stringify(invalid)).not.toContain('provider-secret');
  });

  it('retries transient provider failures and ignores thought parts', async () => {
    let calls = 0;
    const fetcher = vi.fn<AiFetcher>(async (input) => {
      if (String(input).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'retry-user' }), { status: 200 });
      calls++;
      if (calls === 1) return new Response('{}', { status: 503 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'private thought', thought: true }, { text: 'Câu trả lời' }] } }] }), { status: 200 });
    });
    const request = post();
    expect(await processAiRequest(request, request.env, fetcher)).toEqual({ status: 200, body: { reply: 'Câu trả lời' }, headers: undefined });
    expect(calls).toBe(2);
  });

  it('falls back from explicit Gemini 3.8 to Flash-Lite after a timeout without duplicating retries', async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<AiFetcher>(async (input, init) => {
        if (String(input).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'fallback-timeout-user' }));
        if (String(input).includes('gemini-3.8-flash')) return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Phản hồi dự phòng' }] } }] }));
      });
      const request = post({ messages }, { AI_MODEL: 'gemini-3.8-flash' });
      const result = processAiRequest(request, request.env, fetcher);
      await vi.advanceTimersByTimeAsync(28_000);
      expect(await result).toEqual({ status: 200, body: { reply: 'Phản hồi dự phòng' }, headers: undefined });
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(fetcher.mock.calls[2][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
      expect(JSON.parse(fetcher.mock.calls[2][1]?.body as string).generationConfig).toEqual({ maxOutputTokens: 2048 });
      expect((fetcher.mock.calls[2][1]?.headers as Record<string, string>)['x-goog-api-key']).toBe('provider-secret');
    } finally { vi.useRealTimers(); }
  });

  it('falls back for a missing, transient or malformed explicit Gemini 3.8 response', async () => {
    for (const [index, primary] of [new Response('{}', { status: 404 }), new Response('{}', { status: 503 }), new Response('invalid-json')].entries()) {
      const fetcher = vi.fn<AiFetcher>(async (input) => {
        if (String(input).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: `fallback-status-${index}` }));
        if (String(input).includes('gemini-3.8-flash')) return primary;
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Dự phòng' }] } }] }));
      });
      const request = post({ messages }, { AI_MODEL: 'gemini-3.8-flash' });
      expect((await processAiRequest(request, request.env, fetcher)).body.reply).toBe('Dự phòng');
      expect(fetcher).toHaveBeenCalledTimes(3);
    }
  });

  it('uses the fallback for a transport failure and stops if the fallback is quota-limited', async () => {
    const fetcher = vi.fn<AiFetcher>(async (input) => {
      if (String(input).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'fallback-network-user' }));
      if (String(input).includes('gemini-3.8-flash')) throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
      return new Response('{}', { status: 429 });
    });
    const request = post({ messages }, { AI_MODEL: 'gemini-3.8-flash' });
    expect(await processAiRequest(request, request.env, fetcher)).toMatchObject({ status: 429, body: { code: 'PROVIDER_RATE_LIMITED' } });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[2][0]).toContain('gemini-3.5-flash-lite');
  });

  it('does not fall back for definitive Gemini errors or for a custom proxy', async () => {
    for (const [index, status] of [400, 403, 429].entries()) {
      const fetcher = vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: `definitive-${index}` })) : new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED' } }), { status }));
      const request = post({ messages }, { AI_MODEL: 'gemini-3.8-flash' });
      expect((await processAiRequest(request, request.env, fetcher)).status).toBeGreaterThanOrEqual(400);
      expect(fetcher).toHaveBeenCalledTimes(2);
    }
    const proxy = vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: 'custom-proxy-fallback-user' })) : new Response('{}', { status: 503 }));
    const request = post({ messages }, { AI_MODEL: 'gemini-3.8-flash', AI_API_URL: 'https://ai.example.test/v1/models/gemini-3.8-flash:generateContent' });
    expect((await processAiRequest(request, request.env, proxy)).body.code).toBe('AI_UNAVAILABLE');
    expect(proxy).toHaveBeenCalledTimes(3);
    expect(proxy.mock.calls.slice(1).every(([url]) => String(url).startsWith('https://ai.example.test/'))).toBe(true);
  });

  it('bounds the default model to two attempts including a stalled response body', async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<AiFetcher>(async (input) => {
        if (String(input).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'stalled-body-user' }));
        const response = new Response('{}');
        vi.spyOn(response, 'json').mockImplementation(() => new Promise(() => {}));
        return response;
      });
      const request = post({ messages }, { AI_MODEL: '' });
      const result = processAiRequest(request, request.env, fetcher);
      await vi.advanceTimersByTimeAsync(28_299); // first attempt hangs until the 28s provider timeout, retry waits 300ms
      expect(fetcher).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(19_700); // second attempt runs on what the shared 48s deadline still allows
      expect(fetcher).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toMatchObject({ status: 502, body: { code: 'AI_TIMEOUT' } });
      expect(fetcher.mock.calls.slice(1).every(([url]) => String(url).includes('gemini-3.5-flash-lite'))).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('shares a 48-second deadline with authentication and personal context so the browser gets a structured timeout', async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<AiFetcher>(async (input, init) => {
        const url = String(input);
        if (url.includes('/auth/v1/user')) return new Promise(resolve => setTimeout(() => resolve(new Response(JSON.stringify({ id: 'budget-user' }))), 8_000));
        if (url.includes('/rest/v1/')) {
          if (url.includes('/profiles')) return new Promise(resolve => setTimeout(() => resolve(new Response(JSON.stringify([{ id: 'budget-user', settings: { aiDataAccess: 'all' } }]))), 6_000));
          return new Response('[]');
        }
        return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
      });
      const request = post({ messages, includePersonalData: true, settings: { model: 'gemini-3.8-flash' } });
      const result = processAiRequest(request, request.env, fetcher);
      let settled = false; void result.then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(47_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toMatchObject({ status: 502, body: { code: 'AI_TIMEOUT' } });
      expect(fetcher.mock.calls.filter(([url]) => String(url).includes(':generateContent'))).toHaveLength(2);
    } finally { vi.useRealTimers(); }
  });

  it('times out stalled Supabase and metadata bodies without contacting the provider', async () => {
    vi.useFakeTimers();
    try {
      const auth = vi.fn<AiFetcher>(async () => {
        const response = new Response('{}');
        vi.spyOn(response, 'json').mockImplementation(() => new Promise(() => {}));
        return response;
      });
      const request = post();
      const authResult = processAiRequest(request, request.env, auth);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await authResult).toMatchObject({ status: 503, body: { code: 'AUTH_UNAVAILABLE' } });
      expect(auth).toHaveBeenCalledTimes(1);
      const diagnostic = vi.fn<AiFetcher>(async () => {
        const response = new Response('{}');
        vi.spyOn(response, 'json').mockImplementation(() => new Promise(() => {}));
        return response;
      });
      const diagnosticResult = processAiRequest({ method: 'GET', diagnostic: true }, { ...env, AI_MODEL: '' }, diagnostic);
      await vi.advanceTimersByTimeAsync(8_000);
      expect(await diagnosticResult).toMatchObject({ status: 200, body: { model: 'gemini-3.5-flash-lite', diagnostic: { status: 'error', generationTested: false, code: 'AI_TIMEOUT' } } });
      expect(diagnostic).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('reports safety and output limit instead of an empty response', async () => {
    for (const [data, code] of [
      [{ promptFeedback: { blockReason: 'SAFETY' } }, 'AI_CONTENT_BLOCKED'],
      [{ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ thought: true, text: 'private' }] } }] }, 'AI_OUTPUT_LIMIT'],
    ] as const) {
      const fetcher = vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: `empty-${code}` }), { status: 200 }) : new Response(JSON.stringify(data), { status: 200 }));
      const request = post();
      expect((await processAiRequest(request, request.env, fetcher)).body.code).toBe(code);
    }
  });

  it('checks model metadata without inference and caches the diagnostic', async () => {
    const fetcher = vi.fn<AiFetcher>(async () => new Response(JSON.stringify({ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }), { status: 200 }));
    const request = { method: 'GET', diagnostic: true };
    const now = () => 1_000_000;
    const first = await processAiRequest(request, { ...env, AI_MODEL: '' }, fetcher, now);
    expect(first.body).toEqual({ configured: true, provider: 'gemini', model: 'gemini-3.5-flash-lite', diagnostic: { status: 'reachable', generationTested: false, httpStatus: 200 } });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite');
    expect((fetcher.mock.calls[0][1]?.headers as Record<string, string>)['x-goog-api-key']).toBe('provider-secret');
    expect(fetcher.mock.calls[0][1]?.method).toBeUndefined();
    expect(await processAiRequest(request, { ...env, AI_MODEL: '' }, fetcher, now)).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('checks a user-selected model and rejects unsafe model IDs', async () => {
    const fetcher = vi.fn<AiFetcher>(async () => new Response(JSON.stringify({ name: 'models/gemini-helium', supportedGenerationMethods: ['generateContent'] })));
    const result = await processAiRequest({ method: 'GET', diagnostic: true, model: 'models/gemini-helium' }, { ...env, AI_MODEL: '' }, fetcher);
    expect(result.body).toMatchObject({ model: 'gemini-helium', diagnostic: { status: 'reachable', generationTested: false } });
    expect(fetcher.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-helium');
    expect((await processAiRequest({ method: 'GET', diagnostic: true, model: 'https://example.test' }, env, fetcher)).body.code).toBe('AI_MODEL_INVALID');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not call a custom proxy for public diagnostics', async () => {
    const fetcher = vi.fn<AiFetcher>();
    const result = await processAiRequest({ method: 'GET', diagnostic: true }, { ...env, AI_API_URL: 'https://ai.example.test/chat' }, fetcher);
    expect(result.body.diagnostic).toEqual({ status: 'not_tested', generationTested: false });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('returns safe provider errors and handles rate limiting', async () => {
    const fetcher = vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: 'rate-user' }), { status: 200 }) : new Response('provider-secret', { status: 429 }));
    const request = post();
    const result = await processAiRequest(request, request.env, fetcher);
    expect(result.status).toBe(429);
    expect(result.body.code).toBe('PROVIDER_RATE_LIMITED');
    expect(JSON.stringify(result)).not.toContain('provider-secret');
  });

  it('accepts chat above 32 KiB and only rejects requests above the transport safety margin', async () => {
    for (const [size, expected] of [[40_000, 401], [4 * 1024 * 1024 + 1, 413]] as const) {
      const req = { method: 'POST', headers: {}, body: { messages: [{ role: 'user', content: 'a'.repeat(size) }] } } as unknown as IncomingMessage;
      const res = { statusCode: 200, setHeader: vi.fn(), end: vi.fn() } as unknown as ServerResponse;
      await handleAiRequest(req, res, env);
      expect(res.statusCode).toBe(expected);
      expect(JSON.parse(vi.mocked(res.end).mock.calls[0][0] as string).code).toBe(expected === 413 ? 'BODY_TOO_LARGE' : 'AUTH_REQUIRED');
    }
  });

  it('limits repeated requests per authenticated user', async () => {
    const fetcher = provider('limited-user');
    const request = post();
    let now = 1_000_000;
    for (let index = 0; index < 15; index++) expect((await processAiRequest(request, request.env, fetcher, () => now)).status).toBe(200);
    const limited = await processAiRequest(request, request.env, fetcher, () => now);
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    expect(limited.headers?.['Retry-After']).toBe('60');
    now += 60_000;
    expect((await processAiRequest(request, request.env, fetcher, () => now)).status).toBe(200);
  });
});
