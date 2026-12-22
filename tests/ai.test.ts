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

describe('AI API', () => {
  it('reports configuration without exposing secrets', async () => {
    expect(await processAiRequest({ method: 'GET' }, env)).toEqual({ status: 200, body: { configured: true, provider: 'gemini' }, headers: undefined });
    expect(await processAiRequest({ method: 'GET' }, { AI_API_KEY: 'unrelated-provider-key' })).toEqual({ status: 200, body: { configured: false, provider: 'gemini' }, headers: undefined });
    expect(await processAiRequest({ method: 'GET' }, {})).toEqual({ status: 200, body: { configured: false, provider: 'gemini' }, headers: undefined });
  });

  it('rejects unauthenticated and unsupported requests', async () => {
    const fetcher = provider();
    expect((await processAiRequest({ method: 'POST', body: { messages } }, env, fetcher)).status).toBe(401);
    expect((await processAiRequest({ method: 'DELETE' }, env, fetcher)).status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('validates role, message length, size and the final role', async () => {
    const fetcher = provider();
    for (const body of [{}, { messages: [] }, { messages: [{ role: 'system', content: 'x' }] }, { messages: [{ role: 'user', content: ' ' }] }, { messages: [{ role: 'user', content: 'a'.repeat(2001) }] }, { messages: Array.from({ length: 13 }, () => ({ role: 'user', content: 'x' })) }, { messages: [{ role: 'assistant', content: 'x' }] }]) {
      const result = await processAiRequest({ method: 'POST', headers, body }, env, fetcher);
      expect(result.status).toBe(400);
    }
    expect(fetcher).not.toHaveBeenCalled();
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

  it('defaults to the stable Gemini Flash model and ignores unrelated provider keys', async () => {
    const fetcher = provider('gemini-default-user');
    const request = post({ messages }, { GEMINI_API_KEY: 'gemini-key', AI_API_KEY: 'legacy-key', AI_MODEL: '' });
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(200);
    const [url, init] = fetcher.mock.calls[1];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('gemini-key');
    expect(JSON.parse(init?.body as string).generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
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
    const fetcher = vi.fn<AiFetcher>(async () => new Response(JSON.stringify({ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }), { status: 200 }));
    const request = { method: 'GET', diagnostic: true };
    const now = () => 1_000_000;
    const first = await processAiRequest(request, { ...env, AI_MODEL: '' }, fetcher, now);
    expect(first.body).toEqual({ configured: true, provider: 'gemini', diagnostic: { status: 'reachable', generationTested: false, httpStatus: 200 } });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash');
    expect((fetcher.mock.calls[0][1]?.headers as Record<string, string>)['x-goog-api-key']).toBe('provider-secret');
    expect(fetcher.mock.calls[0][1]?.method).toBeUndefined();
    expect(await processAiRequest(request, { ...env, AI_MODEL: '' }, fetcher, now)).toEqual(first);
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

  it('rejects oversized pre-parsed requests before forwarding them', async () => {
    const req = { method: 'POST', headers: {}, body: { messages: [{ role: 'user', content: 'a'.repeat(33_000) }] } } as unknown as IncomingMessage;
    const res = { statusCode: 200, setHeader: vi.fn(), end: vi.fn() } as unknown as ServerResponse;
    await handleAiRequest(req, res, env);
    expect(res.statusCode).toBe(413);
    expect(JSON.parse(vi.mocked(res.end).mock.calls[0][0] as string).code).toBe('BODY_TOO_LARGE');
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
