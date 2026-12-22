// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { AI_ACTIONS, normalizeAiActionResult, parseAiActionResponse, validateAiActionRequest } from '../shared/ai-actions';
import { processAiRequest, type AiEnvironment, type AiFetcher } from '../server/ai';

const env: AiEnvironment = { GEMINI_API_KEY: 'secret', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'public', AI_MODEL: 'test-model' };
const headers = { authorization: 'Bearer session' };
const provider = (user: string, reply: string) => vi.fn<AiFetcher>(async input => String(input).includes('/auth/v1/user') ? new Response(JSON.stringify({ id: user })) : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] })));

function post(body: unknown) { return processAiRequest({ method: 'POST', headers, body }, env, provider('action-user', '{"summary":"OK"}')); }

describe('AI action validation', () => {
  it('exposes all planned actions and strips unselected or unsupported fields', () => {
    expect(AI_ACTIONS).toHaveLength(14);
    const request = validateAiActionRequest({ action: 'note_tasks', text: '  Ghi chú đã chọn  ', data: [{ label: 'Đã chọn', value: 'Nội dung', id: 'private-id' }], userData: 'never', messages: ['never'], locked: false });
    expect(request).toEqual({ action: 'note_tasks', text: 'Ghi chú đã chọn', data: [{ label: 'Đã chọn', value: 'Nội dung' }] });
  });
  it('rejects locked journals, missing scope, oversized text, invalid dates and durations', () => {
    expect(validateAiActionRequest({ action: 'journal_reflect', text: 'riêng tư', locked: true })).toBeNull();
    expect(validateAiActionRequest({ action: 'dashboard_summary', text: 'chỉ hướng dẫn' })).toBeNull();
    expect(validateAiActionRequest({ action: 'note_summary', text: 'x'.repeat(4001) })).toBeNull();
    expect(validateAiActionRequest({ action: 'calendar_suggest', date: '2026-02-30', durationMinutes: 60 })).toBeNull();
    expect(validateAiActionRequest({ action: 'calendar_suggest', date: '2026-12-21', durationMinutes: 10 })).toBeNull();
    expect(validateAiActionRequest({ action: 'dashboard_summary', data: Array.from({ length: 21 }, (_, index) => ({ label: String(index), value: 'x' })) })).toBeNull();
  });
  it('normalizes structured suggestions and filters invalid or unknown categories', () => {
    const result = parseAiActionResponse('note_tasks', '```json\n{"summary":"Gợi ý","tasks":[{"title":"Việc","steps":["A","a","B"],"dueDate":"2026-02-30","priority":"invalid"},{"title":""}]}\n```');
    expect(result).toEqual({ summary: 'Gợi ý', tasks: [{ title: 'Việc', steps: ['A', 'B'] }] });
    expect(normalizeAiActionResult('transaction_category', { categories: ['Ăn uống', 'Không tồn tại'] }, ['Ăn uống', 'Đi lại'])).toEqual({ categories: ['Ăn uống'] });
    expect(normalizeAiActionResult('calendar_suggest', { slots: [] })).toEqual({ slots: [] });
    expect(parseAiActionResponse('note_summary', 'không phải JSON')).toBeNull();
  });
  it('does not allow investment trading recommendations', () => {
    expect(normalizeAiActionResult('investment_explain', { summary: 'Bạn nên mua ngay cổ phiếu này.' })).toBeNull();
    expect(normalizeAiActionResult('investment_explain', { summary: 'Hãy bán bớt tài sản.' })).toBeNull();
    expect(normalizeAiActionResult('investment_explain', { summary: 'Tôi khuyến nghị mua tài sản này.' })).toBeNull();
    expect(normalizeAiActionResult('investment_explain', { summary: 'Không nên mua hoặc bán dựa chỉ vào dữ liệu này.' })).toEqual({ summary: 'Không nên mua hoặc bán dựa chỉ vào dữ liệu này.' });
  });
});

describe('AI action API', () => {
  it('uses structured Gemini output and forwards only the explicitly selected facts', async () => {
    const fetcher = provider('action-forward-user', '{"summary":"Đã xử lý","tasks":[{"title":"Việc đã chọn"}]}');
    const result = await processAiRequest({ method: 'POST', headers, body: { action: 'note_tasks', text: 'Đoạn đã chọn', data: [{ label: 'Phạm vi', value: 'Chỉ mục này', id: 'hidden' }], userData: 'private-data', settings: { model: 'gemini-helium' } } }, env, fetcher);
    expect(result).toMatchObject({ status: 200, body: { result: { summary: 'Đã xử lý', tasks: [{ title: 'Việc đã chọn' }] } } });
    const payload = JSON.parse(fetcher.mock.calls[1][1]?.body as string);
    expect(payload.generationConfig.responseMimeType).toBe('application/json');
    expect(payload.generationConfig.responseSchema.type).toBe('OBJECT');
    expect(payload.systemInstruction.parts[0].text).toContain('Không tự ghi dữ liệu');
    expect(payload.contents).toEqual([{ role: 'user', parts: [{ text: JSON.stringify({ action: 'note_tasks', text: 'Đoạn đã chọn', data: [{ label: 'Phạm vi', value: 'Chỉ mục này' }] }) }] }]);
    expect(JSON.stringify(payload)).not.toMatch(/private-data|hidden/);
  });
  it('rejects locked journal and ambiguous chat/action requests before calling the provider', async () => {
    const fetcher = provider('action-invalid-user', '{"summary":"OK"}');
    for (const body of [{ action: 'journal_reflect', text: 'bí mật', locked: true }, { action: 'note_summary', text: 'x', messages: [{ role: 'user', content: 'x' }] }]) {
      expect(await processAiRequest({ method: 'POST', headers, body }, env, fetcher)).toMatchObject({ status: 400, body: { code: 'AI_ACTION_INVALID' } });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('rejects malformed action output and unsafe investment output', async () => {
    const malformed = provider('action-malformed-user', 'không phải JSON');
    expect(await processAiRequest({ method: 'POST', headers, body: { action: 'note_summary', text: 'x' } }, env, malformed)).toMatchObject({ status: 502, body: { code: 'AI_ACTION_INVALID' } });
    const unsafe = provider('action-unsafe-user', '{"summary":"Bạn nên mua ngay."}');
    expect(await processAiRequest({ method: 'POST', headers, body: { action: 'investment_explain', text: 'dữ liệu' } }, env, unsafe)).toMatchObject({ status: 502, body: { code: 'AI_ACTION_INVALID' } });
  });
  it('requires an authenticated session and selected dashboard scope', async () => {
    expect((await processAiRequest({ method: 'POST', body: { action: 'dashboard_summary', data: [{ label: 'Việc', value: '1' }] } }, env, provider('auth', '{}'))).status).toBe(401);
    expect(await post({ action: 'dashboard_summary', text: 'không chọn phạm vi' })).toMatchObject({ status: 400, body: { code: 'AI_ACTION_INVALID' } });
  });
});
