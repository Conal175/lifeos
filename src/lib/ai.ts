import { getSession } from './supabase';
import { normalizeAiModel, validateAiPreferences, type AiPreferences } from '../../shared/ai-settings';
import { normalizeAiActionResult, validateAiActionRequest, type AiActionRequest, type AiActionResult } from '../../shared/ai-actions';
import { normalizeAiOperations, type AiOperation } from '../../shared/ai-operations';

export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface AiStatus { configured: boolean; provider?: 'gemini'; model?: string }
export interface AiDiagnostic extends AiStatus { diagnostic: { status: 'reachable' | 'error' | 'not_configured' | 'not_tested'; generationTested: boolean; code?: string; httpStatus?: number; message?: string } }
export interface AiContextSummary { categories: string[]; records: number; scanned: number; truncated: boolean; incomplete: boolean; lockedJournal: 'excluded' | 'included'; unavailable: string[] }
interface ChatOptions { includePersonalData?: boolean; operations?: boolean; onContext?: (summary: AiContextSummary) => void; onOperations?: (operations: AiOperation[]) => void }

async function readResponse(response: Response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (response.status === 404) throw new Error('Không tìm thấy API AI (404). Vui lòng kiểm tra route /api/ai-chat trên Vercel.');
    if (response.status === 401 || response.status === 403) throw new Error(`API AI bị chặn (HTTP ${response.status}). Vui lòng kiểm tra bảo vệ triển khai Vercel.`);
    if (response.status === 413) throw new Error('Yêu cầu vượt giới hạn vận chuyển của máy chủ. Hãy chia nội dung thành vài tin nhắn.');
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

async function requestApi(init: RequestInit, timeout: number, path = '/api/ai-chat'): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let received = false;
  let onAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new DOMException('Request timed out', 'AbortError'));
    controller.signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    const response = await Promise.race([fetch(path, { ...init, signal: controller.signal }), aborted]);
    received = true;
    return await Promise.race([readResponse(response), aborted]);
  } catch (error) {
    if (controller.signal.aborted) throw new Error('API AI không phản hồi kịp thời. Vui lòng thử lại hoặc kiểm tra triển khai Vercel. (Mã: AI_CLIENT_TIMEOUT)');
    if (received) throw error;
    throw new Error('Không thể kết nối API AI. Vui lòng kiểm tra mạng hoặc bản triển khai Vercel.');
  } finally { clearTimeout(timer); controller.signal.removeEventListener('abort', onAbort); }
}

export async function getAiStatus(): Promise<AiStatus> {
  const data = await requestApi({ headers: { Accept: 'application/json' }, cache: 'no-store' }, 10_000);
  if (typeof data?.configured !== 'boolean') throw new Error('API AI trả dữ liệu không hợp lệ. Vui lòng kiểm tra bản triển khai Vercel.');
  if (data.provider && data.provider !== 'gemini') throw new Error('API AI chưa dùng Gemini. Vui lòng triển khai lại bản mới nhất.');
  return { configured: data.configured, ...(data.provider === 'gemini' ? { provider: 'gemini' as const } : {}), ...(typeof data.model === 'string' ? { model: data.model } : {}) };
}

export async function checkAiModel(model = 'default'): Promise<AiDiagnostic> {
  const selected = normalizeAiModel(model);
  if (!selected) throw new Error('Model Gemini không hợp lệ. Hãy nhập ID bắt đầu bằng gemini-.');
  const path = `/api/ai-chat?diagnostic=1${selected === 'default' ? '' : `&model=${encodeURIComponent(selected)}`}`;
  const data = await requestApi({ headers: { Accept: 'application/json' }, cache: 'no-store' }, 10_000, path);
  if (typeof data?.configured !== 'boolean' || !data.diagnostic || !['reachable', 'error', 'not_configured', 'not_tested'].includes(data.diagnostic.status) || typeof data.diagnostic.generationTested !== 'boolean') throw new Error('API AI trả dữ liệu kiểm tra model không hợp lệ. Vui lòng thử lại.');
  return data as AiDiagnostic;
}

export async function sendAiMessage(messages: ChatMessage[], preferences?: AiPreferences, options?: ChatOptions): Promise<string> {
  const session = await getSession();
  if (!session?.access_token) throw new Error('Bạn cần đăng nhập để sử dụng trợ lý AI.');
  const settings = preferences === undefined ? undefined : validateAiPreferences(preferences);
  if (preferences !== undefined && !settings) throw new Error('Cài đặt AI không hợp lệ. Vui lòng kiểm tra model và hướng dẫn tùy chỉnh.');
  const data = await requestApi({
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ messages, ...(settings ? { settings } : {}), ...(options?.includePersonalData ? { includePersonalData: true } : {}), ...(options?.operations ? { operations: true } : {}) }),
  }, 55_000);
  if (typeof data?.reply !== 'string' || !data.reply.trim()) throw new Error('Trợ lý AI không trả về nội dung hợp lệ. Vui lòng thử lại.');
  const context = data.context;
  if (options?.includePersonalData && context && Array.isArray(context.categories) && Array.isArray(context.unavailable) && typeof context.records === 'number' && typeof context.scanned === 'number' && typeof context.truncated === 'boolean' && typeof context.incomplete === 'boolean' && ['excluded', 'included'].includes(context.lockedJournal)) options.onContext?.(context as AiContextSummary);
  if (options?.operations) {
    if (!Array.isArray(data.operations)) throw new Error('API chưa trả danh sách thao tác hợp lệ. Chưa có dữ liệu nào được lưu; vui lòng thử lại.');
    options.onOperations?.(normalizeAiOperations(data.operations));
  }
  return data.reply.trim();
}

export async function requestAiAction(request: AiActionRequest, preferences?: AiPreferences): Promise<AiActionResult> {
  const action = validateAiActionRequest(request);
  if (!action) throw new Error('Vui lòng chọn dữ liệu hoặc nhập nội dung hợp lệ. Nhật ký khóa không được gửi cho AI.');
  const session = await getSession();
  if (!session?.access_token) throw new Error('Bạn cần đăng nhập để sử dụng trợ lý AI.');
  const settings = preferences === undefined ? undefined : validateAiPreferences(preferences);
  if (preferences !== undefined && !settings) throw new Error('Cài đặt AI không hợp lệ. Vui lòng kiểm tra model và hướng dẫn tùy chỉnh.');
  const data = await requestApi({ method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ ...action, ...(settings ? { settings } : {}) }) }, 55_000);
  const result = normalizeAiActionResult(action.action, data?.result, action.categories);
  if (!result) throw new Error('Trợ lý AI không trả về gợi ý hợp lệ. Vui lòng thử lại.');
  return result;
}
