import { getSession } from './supabase';

export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface AiStatus { configured: boolean }

async function readResponse(response: Response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) throw new Error('Không tìm thấy dịch vụ AI. Vui lòng kiểm tra cấu hình máy chủ.');
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Không thể kết nối trợ lý AI. Vui lòng thử lại.');
  return data;
}

export async function getAiStatus(): Promise<AiStatus> {
  const response = await fetch('/api/ai-chat', { headers: { Accept: 'application/json' }, cache: 'no-store' });
  const data = await readResponse(response);
  return { configured: data.configured === true };
}

export async function sendAiMessage(messages: ChatMessage[]): Promise<string> {
  const session = await getSession();
  if (!session?.access_token) throw new Error('Bạn cần đăng nhập để sử dụng trợ lý AI.');
  const response = await fetch('/api/ai-chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ messages: messages.slice(-12) }),
  });
  const data = await readResponse(response);
  if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('Trợ lý AI không trả về nội dung hợp lệ. Vui lòng thử lại.');
  return data.reply.trim();
}
