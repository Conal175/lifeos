import type { IncomingMessage, ServerResponse } from 'node:http';

export type AiRole = 'user' | 'assistant';
export interface AiMessage { role: AiRole; content: string }
export type AiEnvironment = Record<string, string | undefined>;
export type AiFetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export interface AiRequest { method?: string; headers?: Record<string, string | string[] | undefined>; body?: unknown }
export interface AiResult { status: number; body: Record<string, unknown>; headers?: Record<string, string> }

const MAX_MESSAGE_LENGTH = 2000;
const MAX_MESSAGES = 12;
const MAX_BODY_BYTES = 32 * 1024;
const RATE_LIMIT = 15;
const RATE_WINDOW = 60_000;
const DEFAULT_GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const rateStore = new Map<string, { count: number; resetAt: number }>();
const systemPrompt = 'Bạn là trợ lý Life OS, hỗ trợ bằng tiếng Việt. Hãy trả lời ngắn gọn, thực tế, có bước hành động khi phù hợp. Giúp lập kế hoạch, quản lý công việc, thói quen và tài chính cá nhân ở mức tổng quát. Không tự nhận có quyền truy cập dữ liệu cá nhân, không tự thực hiện thao tác trong ứng dụng, không đưa lời khuyên đầu tư/y tế/pháp lý chắc chắn. Nếu thiếu dữ liệu, hãy hỏi thêm thay vì suy đoán.';

function json(status: number, body: Record<string, unknown>, headers?: Record<string, string>): AiResult { return { status, body, headers }; }
function header(request: AiRequest, name: string): string { const value = request.headers?.[name] ?? request.headers?.[name.toLowerCase()]; return Array.isArray(value) ? value[0] || '' : value || ''; }
function isObject(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function getApiKey(env: AiEnvironment): string | undefined { return env.GEMINI_API_KEY?.trim(); }

function providerUrl(value?: string): string | null {
  try {
    const url = new URL(value || DEFAULT_GEMINI_ENDPOINT);
    if (url.protocol !== 'https:' || url.username || url.password || url.hostname === 'api.openai.com') return null;
    return url.toString();
  } catch { return null; }
}

async function fetchWithTimeout(fetcher: AiFetcher, url: string, init: RequestInit, timeout: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try { return await fetcher(url, { ...init, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

function validateMessages(body: unknown): AiMessage[] | null {
  if (!isObject(body) || !Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > MAX_MESSAGES) return null;
  const messages: AiMessage[] = [];
  for (const item of body.messages) {
    if (!isObject(item) || (item.role !== 'user' && item.role !== 'assistant') || typeof item.content !== 'string') return null;
    const content = item.content.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH) return null;
    messages.push({ role: item.role, content });
  }
  if (messages[messages.length - 1].role !== 'user') return null;
  return messages;
}

export async function processAiRequest(request: AiRequest, env: AiEnvironment = process.env, fetcher: AiFetcher = fetch, now = Date.now): Promise<AiResult> {
  const method = (request.method || 'GET').toUpperCase();
  if (method === 'GET') return json(200, { configured: Boolean(getApiKey(env)), provider: 'gemini' });
  if (method !== 'POST') return json(405, { error: 'Phương thức không được hỗ trợ.', code: 'METHOD_NOT_ALLOWED' }, { Allow: 'GET, POST' });

  const token = header(request, 'authorization').match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json(401, { error: 'Bạn cần đăng nhập để sử dụng trợ lý AI.', code: 'AUTH_REQUIRED' });
  const messages = validateMessages(request.body);
  if (!messages) return json(400, { error: `Tin nhắn không hợp lệ. Tối đa ${MAX_MESSAGES} tin, mỗi tin ${MAX_MESSAGE_LENGTH} ký tự.`, code: 'INVALID_MESSAGES' });

  const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const supabaseKey = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseKey) return json(503, { error: 'Máy chủ chưa cấu hình xác thực Supabase.', code: 'AUTH_NOT_CONFIGURED' });

  let userId: string;
  try {
    const auth = await fetchWithTimeout(fetcher, `${supabaseUrl}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: supabaseKey }, cache: 'no-store' }, 10_000);
    if (auth.status === 401 || auth.status === 403) return json(401, { error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', code: 'AUTH_EXPIRED' });
    if (!auth.ok) return json(503, { error: 'Không thể xác thực phiên đăng nhập lúc này.', code: 'AUTH_UNAVAILABLE' });
    const user = await auth.json() as { id?: string };
    if (!user.id) return json(401, { error: 'Phiên đăng nhập không hợp lệ.', code: 'AUTH_INVALID' });
    userId = user.id;
  } catch { return json(503, { error: 'Không thể xác thực phiên đăng nhập lúc này.', code: 'AUTH_UNAVAILABLE' }); }

  const apiKey = getApiKey(env);
  if (!apiKey) return json(503, { error: 'Gemini chưa được cấu hình trên máy chủ. Quản trị viên cần thiết lập GEMINI_API_KEY.', code: 'AI_NOT_CONFIGURED' });
  const endpoint = providerUrl(env.AI_API_URL);
  if (!endpoint) return json(503, { error: 'Địa chỉ dịch vụ AI không hợp lệ.', code: 'AI_URL_INVALID' });

  const time = now();
  if (rateStore.size > 1000) for (const [key, value] of rateStore) if (value.resetAt <= time) rateStore.delete(key);
  if (rateStore.size > 5000) { const oldest = rateStore.keys().next().value; if (oldest) rateStore.delete(oldest); }
  const current = rateStore.get(userId);
  if (current && current.resetAt > time && current.count >= RATE_LIMIT) return json(429, { error: 'Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau một phút.', code: 'RATE_LIMITED' }, { 'Retry-After': String(Math.max(1, Math.ceil((current.resetAt - time) / 1000))) });
  rateStore.set(userId, current && current.resetAt > time ? { ...current, count: current.count + 1 } : { count: 1, resetAt: time + RATE_WINDOW });

  try {
    const isGemini = new URL(endpoint).hostname === 'generativelanguage.googleapis.com';
    const response = await fetchWithTimeout(fetcher, endpoint, {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: env.AI_MODEL?.trim() || DEFAULT_GEMINI_MODEL, messages: [{ role: 'system', content: systemPrompt }, ...messages], max_tokens: 2048, stream: false, ...(isGemini ? { reasoning_effort: 'low' } : {}) }),
    }, 25_000);
    if (response.status === 401 || response.status === 403) return json(503, { error: 'Gemini từ chối khóa API. Vui lòng kiểm tra GEMINI_API_KEY và quyền truy cập Gemini API.', code: 'AI_AUTH_FAILED' });
    if (response.status === 404) return json(502, { error: 'Model Gemini không khả dụng. Vui lòng kiểm tra AI_MODEL.', code: 'AI_MODEL_UNAVAILABLE' });
    if (response.status === 429) return json(429, { error: 'Gemini đang giới hạn yêu cầu hoặc tài khoản đã hết quota. Vui lòng kiểm tra hạn mức và thử lại.', code: 'PROVIDER_RATE_LIMITED' });
    if (!response.ok) return json(502, { error: 'Gemini chưa phản hồi thành công. Vui lòng thử lại.', code: 'AI_UNAVAILABLE' });
    const data = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = data.choices?.[0]?.message?.content;
    const reply = typeof content === 'string' ? content.trim() : Array.isArray(content) ? content.filter(item => isObject(item) && item.type === 'text' && typeof item.text === 'string').map(item => (item as { text: string }).text).join('').trim() : '';
    if (!reply) return json(502, { error: 'Dịch vụ AI không trả về nội dung hợp lệ.', code: 'AI_EMPTY_RESPONSE' });
    return json(200, { reply: reply.slice(0, 12000) });
  } catch { return json(502, { error: 'Không thể kết nối dịch vụ AI. Vui lòng thử lại.', code: 'AI_UNAVAILABLE' }); }
}

async function readBody(req: IncomingMessage & { body?: unknown }): Promise<unknown> {
  if (req.body !== undefined) {
    if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > MAX_BODY_BYTES) throw new Error('BODY_TOO_LARGE');
    return req.body;
  }
  const contentLength = Number(req.headers['content-length']);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) throw new Error('BODY_TOO_LARGE');
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error('BODY_TOO_LARGE');
    chunks.push(buffer);
  }
  if (!size) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function handleAiRequest(req: IncomingMessage & { body?: unknown }, res: ServerResponse, env: AiEnvironment = process.env) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  let body: unknown;
  if ((req.method || 'GET').toUpperCase() === 'POST') {
    try { body = await readBody(req); }
    catch (error) {
      const tooLarge = error instanceof Error && error.message === 'BODY_TOO_LARGE';
      res.statusCode = tooLarge ? 413 : 400;
      res.end(JSON.stringify({ error: tooLarge ? 'Yêu cầu quá lớn.' : 'Nội dung yêu cầu không phải JSON hợp lệ.', code: tooLarge ? 'BODY_TOO_LARGE' : 'INVALID_JSON' }));
      return;
    }
  }
  const result = await processAiRequest({ method: req.method, headers: req.headers, body }, env);
  res.statusCode = result.status;
  for (const [key, value] of Object.entries(result.headers || {})) res.setHeader(key, value);
  res.end(JSON.stringify(result.body));
}
