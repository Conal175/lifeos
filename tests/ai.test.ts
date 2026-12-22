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
    : new Response(JSON.stringify({ choices: [{ message: { content: reply } }] }), { status: 200 }));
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
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer provider-secret');
    const payload = JSON.parse(init?.body as string);
    expect(payload.model).toBe('test-model');
    expect(payload.reasoning_effort).toBe('low');
    expect(payload.max_tokens).toBe(2048);
    expect(payload.messages[0].role).toBe('system');
    expect(payload.messages.slice(1)).toEqual(messages);
    expect(JSON.stringify(payload)).not.toContain('must-not-be-forwarded');
    expect(JSON.stringify(result)).not.toContain('provider-secret');
  });

  it('defaults to the stable Gemini Flash model and ignores unrelated provider keys', async () => {
    const fetcher = provider('gemini-default-user');
    const request = post({ messages }, { GEMINI_API_KEY: 'gemini-key', AI_API_KEY: 'legacy-key', AI_MODEL: '' });
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(200);
    const [url, init] = fetcher.mock.calls[1];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer gemini-key');
    expect(JSON.parse(init?.body as string).model).toBe('gemini-3.8-flash');
  });

  it('supports a custom HTTPS Chat Completions endpoint and rejects an insecure one', async () => {
    const fetcher = provider('endpoint-user');
    const request = post({ messages }, { AI_API_URL: 'https://ai.example.test/v1/chat/completions' });
    expect((await processAiRequest(request, request.env, fetcher)).status).toBe(200);
    expect(fetcher.mock.calls[1][0]).toBe('https://ai.example.test/v1/chat/completions');
    const badRequest = post({ messages }, { AI_API_URL: 'http://ai.example.test/chat' });
    expect((await processAiRequest(badRequest, badRequest.env, fetcher)).body.code).toBe('AI_URL_INVALID');
    const openAiRequest = post({ messages }, { AI_API_URL: 'https://api.openai.com/v1/chat/completions' });
    expect((await processAiRequest(openAiRequest, openAiRequest.env, fetcher)).body.code).toBe('AI_URL_INVALID');
  });

  it('explains Gemini key and model errors without exposing provider details', async () => {
    for (const [status, code] of [[401, 'AI_AUTH_FAILED'], [403, 'AI_AUTH_FAILED'], [404, 'AI_MODEL_UNAVAILABLE']] as const) {
      const fetcher = vi.fn<AiFetcher>(async (input) => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: `error-${status}` }), { status: 200 }) : new Response('provider-secret', { status }));
      const request = post();
      const result = await processAiRequest(request, request.env, fetcher);
      expect(result.body.code).toBe(code);
      expect(JSON.stringify(result)).not.toContain('provider-secret');
    }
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
