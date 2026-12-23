export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const MAX_AI_INSTRUCTIONS = 1000;

export const AI_MODELS = [
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', description: 'Nhanh, tiết kiệm; phù hợp trò chuyện và công việc hằng ngày.', badge: 'Khuyên dùng', access: 'Có Free tier' },
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', description: 'Suy luận và lập kế hoạch phức tạp hơn; có thể chậm hơn.', badge: 'Suy luận', access: 'Có Free tier' },
  { id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash', description: 'Cân bằng tốc độ và khả năng xử lý tác vụ đa dạng.', badge: 'Cân bằng', access: 'Có Free tier' },
  { id: 'gemini-helium', name: 'Gemini Helium', description: 'Gemini 4 cho tác vụ đa dạng với mức suy luận linh hoạt.', badge: 'Gemini 4', access: 'Có Free tier' },
  { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite', description: 'Lựa chọn nhẹ cho tác vụ đơn giản và phản hồi nhanh.', badge: 'Nhẹ', access: 'Kiểm tra quota' },
  { id: 'gemini-4-neon', name: 'Gemini Neon', description: 'Suy luận nâng cao cho tác vụ khó; cần dự án trả phí.', badge: 'Trả phí', access: 'Chỉ Paid tier' },
] as const;

export type AiTone = 'friendly' | 'professional' | 'direct';
export type AiResponseLength = 'short' | 'balanced' | 'detailed';
export type AiLanguage = 'vi' | 'en' | 'auto';
export type AiThinking = 'auto' | 'minimal' | 'low' | 'medium' | 'high';
export type AiDataAccess = 'off' | 'all' | 'all_including_locked';
export interface AiWriteAccess { tasks: boolean; calendar: boolean; notes: boolean; development: boolean; journal: boolean; finance: boolean; notifications: boolean; settings: boolean; lockedJournal: boolean }
export const DEFAULT_AI_WRITE_ACCESS: AiWriteAccess = { tasks: true, calendar: true, notes: true, development: true, journal: false, finance: false, notifications: false, settings: false, lockedJournal: false };
export const AI_WRITE_ACCESS_KEYS = ['tasks', 'calendar', 'notes', 'development', 'journal', 'finance', 'notifications', 'settings', 'lockedJournal'] as const;

export function normalizeAiDataAccess(value: unknown): AiDataAccess {
  return value === 'all' || value === 'all_including_locked' ? value : 'off';
}

export function normalizeAiWriteAccess(value: unknown): AiWriteAccess {
  const result = { ...DEFAULT_AI_WRITE_ACCESS };
  if (value && typeof value === 'object' && !Array.isArray(value)) for (const key of AI_WRITE_ACCESS_KEYS) if (typeof (value as Record<string, unknown>)[key] === 'boolean') result[key] = (value as Record<string, boolean>)[key];
  if (!result.journal) result.lockedJournal = false;
  return result;
}

export function sameAiWriteAccess(left: AiWriteAccess, right: AiWriteAccess): boolean { return AI_WRITE_ACCESS_KEYS.every(key => left[key] === right[key]); }

export interface AiPreferences {
  model: string;
  tone: AiTone;
  responseLength: AiResponseLength;
  language: AiLanguage;
  thinking: AiThinking;
  askQuestions: boolean;
  useSteps: boolean;
  customInstructions: string;
}

export const DEFAULT_AI_PREFERENCES: AiPreferences = {
  model: 'default', tone: 'friendly', responseLength: 'balanced', language: 'vi', thinking: 'auto', askQuestions: true, useSteps: true, customInstructions: '',
};

export const AI_TONES: { value: AiTone; label: string; description: string }[] = [
  { value: 'friendly', label: 'Thân thiện', description: 'Gần gũi, dễ hiểu và tích cực.' },
  { value: 'professional', label: 'Chuyên nghiệp', description: 'Rõ ràng, trang trọng và có cấu trúc.' },
  { value: 'direct', label: 'Thẳng vào vấn đề', description: 'Ngắn gọn, ưu tiên câu trả lời trực tiếp.' },
];

export const AI_LENGTHS: { value: AiResponseLength; label: string; description: string }[] = [
  { value: 'short', label: 'Ngắn', description: 'Chỉ ý chính' },
  { value: 'balanced', label: 'Cân bằng', description: 'Vừa đủ chi tiết' },
  { value: 'detailed', label: 'Chi tiết', description: 'Giải thích và ví dụ' },
];

export const AI_LANGUAGES: { value: AiLanguage; label: string }[] = [
  { value: 'vi', label: 'Tiếng Việt' }, { value: 'en', label: 'English' }, { value: 'auto', label: 'Theo ngôn ngữ tin nhắn' },
];

export const AI_THINKING: { value: AiThinking; label: string }[] = [
  { value: 'auto', label: 'Tự động (khuyên dùng)' }, { value: 'minimal', label: 'Tối thiểu' }, { value: 'low', label: 'Nhanh' }, { value: 'medium', label: 'Cân bằng' }, { value: 'high', label: 'Sâu' },
];

function object(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }

export function normalizeAiModel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const model = value.trim().replace(/^models\//, '');
  if (model === 'default') return model;
  return /^gemini-[a-z0-9][a-z0-9._-]{0,79}$/i.test(model) ? model.toLowerCase() : null;
}

export function isKnownAiModel(model: string): boolean { return AI_MODELS.some(option => option.id === model); }

export function aiModelName(model: string, defaultModel = DEFAULT_GEMINI_MODEL): string {
  if (model === 'default') return AI_MODELS.find(option => option.id === defaultModel)?.name || (defaultModel === 'default' ? DEFAULT_GEMINI_MODEL : defaultModel);
  return AI_MODELS.find(option => option.id === model)?.name || model;
}

export function aiThinkingOptions(model: string): AiThinking[] {
  if (model === 'gemini-3.8-flash' || model === 'gemini-4-neon' || model === 'gemini-4-carbon') return ['auto', 'low', 'medium', 'high'];
  if (model === 'gemini-3.5-flash-lite' || model === 'gemini-3.6-flash' || model === 'gemini-helium' || model === 'gemini-2.5-flash-lite' || model === 'gemini-2.5-flash') return ['auto', 'minimal', 'low', 'medium', 'high'];
  return ['auto'];
}

export function validateAiPreferences(value: unknown): AiPreferences | null {
  if (value === undefined) return { ...DEFAULT_AI_PREFERENCES };
  if (!object(value)) return null;
  const model = value.model === undefined ? 'default' : normalizeAiModel(value.model);
  if (model === null) return null;
  const tone = value.tone ?? DEFAULT_AI_PREFERENCES.tone;
  const responseLength = value.responseLength ?? DEFAULT_AI_PREFERENCES.responseLength;
  const language = value.language ?? DEFAULT_AI_PREFERENCES.language;
  const thinking = value.thinking ?? DEFAULT_AI_PREFERENCES.thinking;
  const askQuestions = value.askQuestions ?? DEFAULT_AI_PREFERENCES.askQuestions;
  const useSteps = value.useSteps ?? DEFAULT_AI_PREFERENCES.useSteps;
  const customInstructions = value.customInstructions ?? '';
  if (!AI_TONES.some(option => option.value === tone) || !AI_LENGTHS.some(option => option.value === responseLength) || !AI_LANGUAGES.some(option => option.value === language) || !AI_THINKING.some(option => option.value === thinking)) return null;
  if (typeof askQuestions !== 'boolean' || typeof useSteps !== 'boolean' || typeof customInstructions !== 'string' || customInstructions.trim().length > MAX_AI_INSTRUCTIONS) return null;
  if (model !== 'default' && thinking !== 'auto' && !aiThinkingOptions(model).includes(thinking as AiThinking)) return null;
  return { model, tone: tone as AiTone, responseLength: responseLength as AiResponseLength, language: language as AiLanguage, thinking: thinking as AiThinking, askQuestions, useSteps, customInstructions: customInstructions.trim() };
}

export function normalizeAiPreferences(value: unknown): AiPreferences {
  return validateAiPreferences(value) || { ...DEFAULT_AI_PREFERENCES };
}

export function sameAiPreferences(left: AiPreferences, right: AiPreferences): boolean { return JSON.stringify(left) === JSON.stringify(right); }
