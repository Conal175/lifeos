export const AI_ACTIONS = [
  'note_summary', 'note_tasks', 'task_breakdown', 'calendar_suggest', 'finance_explain',
  'transaction_category', 'finance_scenario', 'investment_explain', 'goal_plan', 'habit_plan',
  'weekly_plan', 'progress_reflect', 'dashboard_summary', 'journal_reflect',
] as const;

export type AiAction = typeof AI_ACTIONS[number];
export type AiPriority = 'low' | 'medium' | 'high' | 'urgent';
export interface AiFact { label: string; value: string }
export interface AiTaskSuggestion { title: string; steps?: string[]; dueDate?: string; priority?: AiPriority }
export interface AiHabitSuggestion { name: string; frequency: 'daily' | 'weekly' }
export interface AiSlot { title?: string; date: string; start: string; end: string }
export interface AiActionRequest {
  action: AiAction;
  text?: string;
  instruction?: string;
  data?: AiFact[];
  date?: string;
  durationMinutes?: number;
  categories?: string[];
  locked?: boolean;
}
export interface AiActionResult {
  summary?: string;
  tasks?: AiTaskSuggestion[];
  steps?: string[];
  milestones?: string[];
  habits?: AiHabitSuggestion[];
  slots?: AiSlot[];
  categories?: string[];
}

export const AI_ACTION_LABELS: Record<AiAction, string> = {
  note_summary: 'Tóm tắt ghi chú', note_tasks: 'Gợi ý công việc', task_breakdown: 'Chia công việc',
  calendar_suggest: 'Gợi ý khung giờ', finance_explain: 'Giải thích tài chính', transaction_category: 'Gợi ý danh mục',
  finance_scenario: 'Kịch bản tiết kiệm / trả nợ', investment_explain: 'Giải thích danh mục',
  goal_plan: 'Chia mục tiêu thành mốc', habit_plan: 'Thói quen & kế hoạch tuần', weekly_plan: 'Kế hoạch tuần',
  progress_reflect: 'Phản ánh tiến độ', dashboard_summary: 'Tóm tắt hôm nay', journal_reflect: 'Phản ánh đoạn nhật ký',
};

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): string | undefined => typeof value === 'string' ? value.trim().slice(0, max) || undefined : undefined;
const list = (value: unknown, max: number, limit: number): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(item => { const entry = text(item, max); if (!entry || seen.has(entry.toLocaleLowerCase('vi'))) return []; seen.add(entry.toLocaleLowerCase('vi')); return [entry]; }).slice(0, limit);
};
export const isAiDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const validDate = (value: unknown): string | undefined => isAiDate(value) ? value : undefined;
const validTime = (value: unknown): string | undefined => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : undefined;

export function isAiAction(value: unknown): value is AiAction { return typeof value === 'string' && (AI_ACTIONS as readonly string[]).includes(value); }

export function validateAiActionRequest(value: unknown): AiActionRequest | null {
  if (!object(value) || !isAiAction(value.action)) return null;
  const action = value.action;
  if (value.locked === true && action === 'journal_reflect') return null;
  if (value.locked !== undefined && typeof value.locked !== 'boolean') return null;
  if (value.text !== undefined && (typeof value.text !== 'string' || value.text.length > 4000)) return null;
  if (value.instruction !== undefined && (typeof value.instruction !== 'string' || value.instruction.length > 500)) return null;
  if (value.data !== undefined && (!Array.isArray(value.data) || value.data.length > 20)) return null;
  if (value.categories !== undefined && !Array.isArray(value.categories)) return null;
  if (value.date !== undefined && !validDate(value.date)) return null;
  if (value.durationMinutes !== undefined && (typeof value.durationMinutes !== 'number' || !Number.isInteger(value.durationMinutes) || value.durationMinutes < 15 || value.durationMinutes > 240)) return null;
  const data = Array.isArray(value.data) ? value.data.slice(0, 20).flatMap(item => {
    if (!object(item)) return [];
    const label = text(item.label, 80); const fact = text(item.value, 400);
    return label && fact ? [{ label, value: fact }] : [];
  }) : [];
  const categories = list(value.categories, 80, 20);
  const selectedText = text(value.text, 4000);
  const instruction = text(value.instruction, 500);
  if ((selectedText?.length || 0) + (instruction?.length || 0) + data.reduce((total, item) => total + item.label.length + item.value.length, 0) > 9000) return null;
  if (['note_summary', 'note_tasks', 'transaction_category', 'journal_reflect'].includes(action) && !selectedText) return null;
  if (['task_breakdown', 'goal_plan', 'finance_explain', 'finance_scenario', 'investment_explain', 'habit_plan', 'weekly_plan', 'progress_reflect'].includes(action) && !selectedText && data.length === 0) return null;
  if (action === 'dashboard_summary' && data.length === 0) return null;
  if (action === 'calendar_suggest' && (!value.date || !value.durationMinutes)) return null;
  return { action, ...(selectedText ? { text: selectedText } : {}), ...(instruction ? { instruction } : {}), ...(data.length ? { data } : {}), ...(categories.length ? { categories } : {}), ...(value.date ? { date: value.date as string } : {}), ...(value.durationMinutes ? { durationMinutes: value.durationMinutes as number } : {}) };
}

export function normalizeAiActionResult(action: AiAction, value: unknown, knownCategories?: string[]): AiActionResult | null {
  if (!object(value)) return null;
  const summary = text(value.summary, 6000);
  const result: AiActionResult = {};
  if (summary) result.summary = summary;
  if (action === 'note_tasks' && Array.isArray(value.tasks)) {
    result.tasks = value.tasks.slice(0, 8).flatMap(item => {
      if (!object(item)) return [];
      const title = text(item.title, 160); if (!title) return [];
      const steps = list(item.steps, 160, 10);
      const dueDate = validDate(item.dueDate);
      const priority = ['low', 'medium', 'high', 'urgent'].includes(String(item.priority)) ? item.priority as AiPriority : undefined;
      return [{ title, ...(steps.length ? { steps } : {}), ...(dueDate ? { dueDate } : {}), ...(priority ? { priority } : {}) }];
    });
  }
  if (action === 'task_breakdown' && Array.isArray(value.steps)) result.steps = list(value.steps, 160, 12);
  if (action === 'goal_plan' && Array.isArray(value.milestones)) result.milestones = list(value.milestones, 160, 12);
  if ((action === 'habit_plan' || action === 'weekly_plan') && Array.isArray(value.habits)) {
    result.habits = value.habits.slice(0, 8).flatMap(item => {
      if (!object(item)) return [];
      const name = text(item.name, 120); if (!name) return [];
      return [{ name, frequency: item.frequency === 'weekly' ? 'weekly' as const : 'daily' as const }];
    });
  }
  if (action === 'calendar_suggest' && Array.isArray(value.slots)) {
    result.slots = value.slots.slice(0, 8).flatMap(item => {
      if (!object(item)) return [];
      const date = validDate(item.date); const start = validTime(item.start); const end = validTime(item.end);
      if (!date || !start || !end || end <= start) return [];
      const title = text(item.title, 160);
      return [{ date, start, end, ...(title ? { title } : {}) }];
    });
  }
  if (action === 'transaction_category' && Array.isArray(value.categories)) {
    const categories = list(value.categories, 80, 4);
    result.categories = knownCategories?.length ? categories.map(category => knownCategories.find(known => known.trim().toLocaleLowerCase('vi') === category.toLocaleLowerCase('vi'))).filter((category): category is string => Boolean(category)) : categories;
  }
  if (action === 'investment_explain' && summary && investmentAdvice(summary)) return null;
  const explicitEmpty = (action === 'calendar_suggest' && Array.isArray(value.slots)) || (action === 'transaction_category' && Array.isArray(value.categories));
  const hasContent = Boolean(summary || result.tasks?.length || result.steps?.length || result.milestones?.length || result.habits?.length || result.slots?.length || result.categories?.length || explicitEmpty);
  return hasContent ? result : null;
}

export function parseAiActionResponse(action: AiAction, raw: string, categories?: string[]): AiActionResult | null {
  try { return normalizeAiActionResult(action, JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')), categories); } catch { return null; }
}

export function investmentAdvice(value: string): boolean {
  const lower = value.toLocaleLowerCase('vi');
  const patterns = [/(?:\b(?:nên|hãy|khuyên|khuyến nghị|đề xuất|đề nghị|cân nhắc|phải)\s+(?:ngay\s+)?(?:mua|bán|chốt lời|cắt lỗ|đặt lệnh|đầu tư vào|nắm giữ|tăng tỷ trọng|giảm tỷ trọng|short|long|all-in))/, /\b(?:mua|bán|chốt lời|cắt lỗ|đặt lệnh)\s+(?:ngay|thêm|bớt|vào lúc này|bây giờ|khi giá)/, /\b(?:buy|sell|short|long|all-in)\s+(?:now|today|this|the stock|the asset)/, /\b(?:recommend|should|consider)\s+(?:buying|selling|buy|sell|hold)\b/];
  return patterns.some(pattern => {
    const match = pattern.exec(lower);
    if (!match) return false;
    const before = lower.slice(Math.max(0, match.index - 18), match.index);
    return !/(?:không|đừng|không bao giờ|không nên|do not|don't|never)\s*$/.test(before);
  });
}

export function aiActionInstruction(action: AiAction): string {
  const common = 'Trả về JSON hợp lệ duy nhất, không markdown hoặc giải thích ngoài JSON. Không tự đọc dữ liệu hay giả định dữ liệu cá nhân; chỉ dùng nội dung được chọn. Không tự ghi dữ liệu. Không bịa số tiền, hạn nợ, tiến độ, ngày hay sự kiện. Chỉ đề xuất, mọi thay đổi đều cần người dùng xác nhận. Câu trả lời bằng tiếng Việt trừ khi cài đặt ngôn ngữ khác.';
  const instructions: Record<AiAction, string> = {
    note_summary: 'Tóm tắt đúng đoạn được chọn, chỉ nêu ý chính và điểm cần làm rõ. JSON: {"summary":"..."}.',
    note_tasks: 'Từ đoạn ghi chú, đề xuất tối đa 8 công việc cụ thể và tối đa 10 bước nhỏ mỗi việc; không bịa hạn hoặc mức ưu tiên nếu không có trong dữ liệu. JSON: {"summary":"...","tasks":[{"title":"...","steps":["..."],"dueDate":"YYYY-MM-DD nếu có trong dữ liệu","priority":"low|medium|high|urgent nếu có"}]}.',
    task_breakdown: 'Chia công việc đã chọn thành tối đa 12 bước nhỏ, cụ thể, không lặp bước đã có. JSON: {"summary":"...","steps":["..."]}.',
    calendar_suggest: 'Đề xuất tối đa 8 khung giờ trong ngày và thời lượng đã chọn; chỉ chọn từ các khung giờ trống được ứng dụng gửi nếu có. Không bịa lịch bận. Nếu không có khung giờ phù hợp, để slots rỗng. Mỗi slot có date YYYY-MM-DD, start/end HH:mm, title ngắn. JSON: {"summary":"...","slots":[{"title":"...","date":"YYYY-MM-DD","start":"HH:mm","end":"HH:mm"}]}.',
    finance_explain: 'Giải thích thu/chi, ngân sách hoặc báo cáo từ dữ liệu được chọn; không tự sửa giao dịch hay thanh toán. Không bịa số liệu; chỉ giải thích số đã được tính trong dữ liệu. JSON: {"summary":"..."}.',
    transaction_category: 'Chỉ gợi ý tối đa 4 danh mục có trong danh sách categories người dùng cung cấp; không tạo danh mục mới. Nếu không phù hợp, trả categories rỗng và giải thích. JSON: {"summary":"...","categories":["..."]}.',
    finance_scenario: 'Giải thích các kịch bản tiết kiệm/trả nợ do ứng dụng đã tính; không tự tính hoặc bịa số tiền, hạn, lãi suất, số tháng. Không tự sửa giao dịch, quỹ hay thanh toán. JSON: {"summary":"..."}.',
    investment_explain: 'Chỉ giải thích dữ liệu danh mục người dùng nhập, không đưa khuyến nghị mua/bán, giao dịch, thời điểm vào/ra, hay dự đoán giá. Không bịa giá thị trường hoặc lợi nhuận. JSON: {"summary":"..."}.',
    goal_plan: 'Chia mục tiêu đã chọn thành tối đa 12 mốc cụ thể, không lặp mốc đã có, không bịa hạn. JSON: {"summary":"...","milestones":["..."]}.',
    habit_plan: 'Đề xuất tối đa 8 thói quen cụ thể, không lặp thói quen đã có; thêm trong summary kế hoạch tuần phù hợp từ dữ liệu người dùng chọn. JSON: {"summary":"...","habits":[{"name":"...","frequency":"daily|weekly"}]}.',
    weekly_plan: 'Lập kế hoạch tuần từ dữ liệu được chọn và không tự ghi lịch. JSON: {"summary":"..."}.',
    progress_reflect: 'Phản ánh tiến độ từ dữ liệu được chọn, nêu điều đã làm, điểm khó và bước tiếp theo; không bịa tiến độ. JSON: {"summary":"..."}.',
    dashboard_summary: 'Tóm tắt hôm nay chỉ từ các phạm vi người dùng chọn; ưu tiên việc quan trọng, không bịa dữ liệu, không gửi hoặc suy diễn các phạm vi chưa chọn. JSON: {"summary":"..."}.',
    journal_reflect: 'Chỉ phản ánh đúng đoạn nhật ký được chọn, không phân tích các đoạn khác, không chẩn đoán hay giả định, không gửi nhật ký khóa. JSON: {"summary":"..."}.',
  };
  return `${common}\nNhiệm vụ ${action}: ${instructions[action]}`;
}

export const AI_ACTION_RESPONSE_SCHEMA = {
  type: 'OBJECT', properties: {
    summary: { type: 'STRING' },
    tasks: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' }, steps: { type: 'ARRAY', items: { type: 'STRING' } }, dueDate: { type: 'STRING' }, priority: { type: 'STRING' } } } },
    steps: { type: 'ARRAY', items: { type: 'STRING' } }, milestones: { type: 'ARRAY', items: { type: 'STRING' } },
    habits: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, frequency: { type: 'STRING' } } } },
    slots: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' }, date: { type: 'STRING' }, start: { type: 'STRING' }, end: { type: 'STRING' } } } },
    categories: { type: 'ARRAY', items: { type: 'STRING' } },
  },
} as const;
