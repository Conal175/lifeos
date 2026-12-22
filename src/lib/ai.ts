import { getSession } from './supabase';

export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface AiStatus { configured: boolean; provider?: 'gemini' }

async function readResponse(response: Response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (response.status === 404) throw new Error('Không tìm thấy API AI (404). Vui lòng kiểm tra route /api/ai-chat trên Vercel.');
    if (response.status === 401 || response.status === 403) throw new Error(`API AI bị chặn (HTTP ${response.status}). Vui lòng kiểm tra bảo vệ triển khai Vercel.`);
    if (response.status >= 500) throw new Error(`API AI lỗi máy chủ (HTTP ${response.status}). Vui lòng kiểm tra function /api/ai-chat trên Vercel.`);
    if (contentType.includes('text/html')) throw new Error(`API AI trả trang HTML thay vì JSON (HTTP ${response.status}). Vui lòng kiểm tra route /api/ai-chat trên Vercel.`);
    throw new Error(`API AI không trả JSON (HTTP ${response.status}). Vui lòng kiểm tra máy chủ.`);
  }
  let data: any;
  try { data = await response.json(); }
  catch { throw new Error(`API AI trả JSON không hợp lệ (HTTP ${response.status}). Vui lòng thử lại.`); }
  if (!response.ok) {
    const message = typeof data?.error === 'string' ? data.error : `API AI trả lỗi HTTP ${response.status}. Vui lòng thử lại.`;
    const code = typeof data?.code === 'string' && /^(AI_|PROVIDER_)[A-Z0-9_]+$/.test(data.code) ? ` (Mã: ${data.code})` : '';
    throw new Error(`${message}${code}`);
  }
  return data;
}

async function requestApi(init: RequestInit, timeout: number): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let received = false;
  let onAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new DOMException('Request timed out', 'AbortError'));
    controller.signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    const response = await Promise.race([fetch('/api/ai-chat', { ...init, signal: controller.signal }), aborted]);
    received = true;
    return await Promise.race([readResponse(response), aborted]);
  } catch (error) {
    if (controller.signal.aborted) throw new Error('API AI không phản hồi kịp thời. Vui lòng thử lại hoặc kiểm tra triển khai Vercel.');
    if (received) throw error;
    throw new Error('Không thể kết nối API AI. Vui lòng kiểm tra mạng hoặc bản triển khai Vercel.');
  } finally { clearTimeout(timer); controller.signal.removeEventListener('abort', onAbort); }
}

export async function getAiStatus(): Promise<AiStatus> {
  const data = await requestApi({ headers: { Accept: 'application/json' }, cache: 'no-store' }, 10_000);
  if (typeof data?.configured !== 'boolean') throw new Error('API AI trả dữ liệu không hợp lệ. Vui lòng kiểm tra bản triển khai Vercel.');
  if (data.provider && data.provider !== 'gemini') throw new Error('API AI chưa dùng Gemini. Vui lòng triển khai lại bản mới nhất.');
  return { configured: data.configured, ...(data.provider === 'gemini' ? { provider: 'gemini' as const } : {}) };
}

export async function sendAiMessage(messages: ChatMessage[]): Promise<string> {
  const session = await getSession();
  if (!session?.access_token) throw new Error('Bạn cần đăng nhập để sử dụng trợ lý AI.');
  const data = await requestApi({
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ messages: messages.slice(-12) }),
  }, 55_000);
  if (typeof data?.reply !== 'string' || !data.reply.trim()) throw new Error('Trợ lý AI không trả về nội dung hợp lệ. Vui lòng thử lại.');
  return data.reply.trim();
}
