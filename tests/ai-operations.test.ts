import { describe, expect, it } from 'vitest';
import { AI_ACTIVE_OPERATION_TYPES, AI_CHAT_OPERATIONS_SCHEMA, aiOperationGroup, aiOperationInstruction, aiOperationValidation, normalizeAiOperations, parseAiChatOperations, wantsAiOperations } from '../shared/ai-operations';

const task = { type: 'task.create', title: 'Soạn báo cáo', steps: ['Thu thập', 'Thu thập', 'Viết'], priority: 'high', dueDate: '2026-12-21' };

describe('AI chat operation contract', () => {
  it('only enables operations for explicit action requests, never for plain conversation', () => {
    expect(wantsAiOperations('Tạo công việc và đặt lịch ngày mai')).toBe(true);
    expect(wantsAiOperations('Lập kế hoạch hôm nay')).toBe(false);
    expect(wantsAiOperations('Sắp xếp lịch cho ngày mai')).toBe(false);
    expect(wantsAiOperations('Create a task and schedule an event')).toBe(true);
    expect(wantsAiOperations('Chỉ gợi ý, không tạo công việc')).toBe(false);
    expect(wantsAiOperations('Chỉ đề xuất tạo công việc')).toBe(false);
    expect(wantsAiOperations('Only suggest create a task')).toBe(false);
    expect(wantsAiOperations('Đừng lưu dữ liệu')).toBe(false);
    expect(wantsAiOperations('Giúp tôi lên kế hoạch')).toBe(false);
    expect(wantsAiOperations('Lên kế hoạch tuần này cho tôi')).toBe(false);
    expect(wantsAiOperations('Giúp tôi lập kế hoạch học IELTS trong 4 tuần')).toBe(false);
    expect(wantsAiOperations('Help me plan my week')).toBe(false);
    expect(wantsAiOperations('Turn this plan into tasks')).toBe(true);
    expect(wantsAiOperations('Biến kế hoạch này thành công việc')).toBe(true);
    expect(wantsAiOperations('Lưu kế hoạch thành công việc giúp tôi')).toBe(true);
    expect(wantsAiOperations('Tôi không muốn tạo công việc')).toBe(false);
    expect(wantsAiOperations('Tóm tắt báo cáo')).toBe(false);
    expect(wantsAiOperations('Explain the plan')).toBe(false);
    expect(wantsAiOperations('Hôm nay trời đẹp nhỉ')).toBe(false);
  });

  it('keeps normal conversation normal even mid-planning, until an action is requested', () => {
    const history = [{ role: 'user', content: 'Giúp tôi lên kế hoạch' }, { role: 'assistant', content: 'Bạn muốn tập trung vào mục tiêu gì?' }];
    expect(wantsAiOperations('Tôi muốn học IELTS, mỗi ngày 2 giờ', history)).toBe(false);
    expect(wantsAiOperations('Được, làm đi', history)).toBe(false);
    expect(wantsAiOperations('Chỉ gợi ý, không tạo công việc', history)).toBe(false);
    expect(wantsAiOperations('Tóm tắt báo cáo', history)).toBe(false);
    expect(wantsAiOperations('Tạo công việc từ kế hoạch này', history)).toBe(true);
    expect(wantsAiOperations('Tôi có 2 giờ mỗi ngày', [{ role: 'user', content: 'Xin chào' }, { role: 'assistant', content: 'Bạn cần gì?' }])).toBe(false);
  });

  it('normalizes a whitelist, strips unsafe fields, deduplicates steps and validates dates and enums', () => {
    const result = normalizeAiOperations([{ ...task, userId: 'foreign', sql: 'DELETE', priority: 'invalid', dueDate: '2026-02-30', steps: [' Thu thập ', 'thu thập', 'Viết'] }, { type: 'settings.update', theme: 'dark', aiDataAccess: 'all' }, { type: 'delete_all' }]);
    expect(result).toEqual([{ type: 'task.create', title: 'Soạn báo cáo', steps: ['Thu thập', 'Viết'] }, { type: 'settings.update', theme: 'dark' }]);
    expect(aiOperationGroup(result[0].type)).toBe('tasks');
    expect(aiOperationGroup(result[1].type)).toBe('settings');
  });

  it('parses structured output, rejects unsupported operations and accepts an empty preview', () => {
    expect(parseAiChatOperations('```json\n{"reply":"Xem trước","operations":[{"type":"task.create","title":"Việc"}]}\n```')).toEqual({ reply: 'Xem trước', operations: [{ type: 'task.create', title: 'Việc' }] });
    expect(parseAiChatOperations('{"reply":"Chỉ giải thích","operations":[]}')).toEqual({ reply: 'Chỉ giải thích', operations: [] });
    expect(parseAiChatOperations('{"reply":"Không hợp lệ","operations":[{"type":"delete_all"}]}')).toBeNull();
    expect(parseAiChatOperations('plain text')).toBeNull();
  });

  it('preserves long structured chat replies', () => {
    const reply = 'Phản hồi dài '.repeat(1500).trim();
    expect(parseAiChatOperations(JSON.stringify({ reply, operations: [] }))).toEqual({ reply, operations: [] });
  });

  it('requires explicit data for writes and validates calendar, finance and settings fields', () => {
    expect(aiOperationValidation({ type: 'task.create', title: 'Việc' })).toBeNull();
    expect(aiOperationValidation({ type: 'task.create' })).toContain('tiêu đề');
    expect(aiOperationValidation({ type: 'event.create', title: 'Họp', date: '2026-12-21', start: '10:00', end: '09:00' })).toContain('kết thúc');
    expect(aiOperationValidation({ type: 'event.create', title: 'Nghỉ', date: '2026-12-21', allDay: true })).toBeNull();
    expect(aiOperationValidation({ type: 'transaction.create', kind: 'expense', amount: 12.345, category: 'Ăn', date: '2026-12-21' })).toContain('thập phân');
    expect(aiOperationValidation({ type: 'settings.update', currency: 'VND' })).toBeNull();
    expect(aiOperationValidation({ type: 'settings.update', currency: 'INVALID' })).toContain('không hợp lệ');
  });

  it('supports deposit and standalone bank interest operations without market fields', () => {
    const deposit = normalizeAiOperations([{ type: 'investment.create', name: 'Sổ', kind: 'deposit', principal: 1000000, annualRate: 5.5, startDate: '2026-01-31', termMonths: 6 }]);
    expect(deposit[0]).toMatchObject({ kind: 'deposit', maturityDate: '2026-07-31' }); expect(aiOperationValidation(deposit[0])).toBeNull();
    expect(aiOperationValidation({ type: 'investment.create', name: 'Lãi', kind: 'bank_interest', interestReceived: 250 })).toBeNull();
    expect(aiOperationValidation({ type: 'investment.create', name: 'Sổ', kind: 'deposit', principal: 100 })).toContain('lãi suất');
  });

  it('describes all operations and includes safety and Vietnam time in the provider prompt', () => {
    const prompt = aiOperationInstruction('2026-12-21', '18:30');
    expect(prompt).toContain('Asia/Ho_Chi_Minh'); expect(prompt).toContain('18:30'); expect(prompt).toContain('không tự thực hiện'); expect(prompt).toContain('task.create'); expect(prompt).toContain('savings.movement'); expect(prompt).toContain('luôn đề xuất task.create'); expect(prompt).toContain('có thể bỏ dueDate'); expect(prompt).toContain('tối đa 10 công việc');
    expect(AI_CHAT_OPERATIONS_SCHEMA.properties.operations.items.properties.type.enum).toEqual(AI_ACTIVE_OPERATION_TYPES);
    expect(prompt).not.toContain('note.create'); expect(normalizeAiOperations([{ type: 'note.create', title: 'Cũ' }])).toEqual([]); expect(aiOperationValidation({ type: 'note.create', title: 'Cũ' })).toContain('không được hỗ trợ'); expect(aiOperationValidation({ type: 'journal.create', date: '2026-12-21', content: 'Bài', mood: null })).toBeNull();
  });
});
