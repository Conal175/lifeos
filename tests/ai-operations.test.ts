import { describe, expect, it } from 'vitest';
import { AI_CHAT_OPERATIONS_SCHEMA, AI_OPERATION_TYPES, aiOperationGroup, aiOperationInstruction, aiOperationValidation, normalizeAiOperations, parseAiChatOperations, wantsAiOperations } from '../shared/ai-operations';

const task = { type: 'task.create', title: 'Soạn báo cáo', steps: ['Thu thập', 'Thu thập', 'Viết'], priority: 'high', dueDate: '2026-12-21' };

describe('AI chat operation contract', () => {
  it('recognizes explicit Vietnamese and English actions without treating negative requests as writes', () => {
    expect(wantsAiOperations('Tạo công việc và đặt lịch ngày mai')).toBe(true);
    expect(wantsAiOperations('Lập kế hoạch hôm nay')).toBe(true);
    expect(wantsAiOperations('Sắp xếp lịch cho ngày mai')).toBe(true);
    expect(wantsAiOperations('Create a task and schedule an event')).toBe(true);
    expect(wantsAiOperations('Chỉ gợi ý, không tạo công việc')).toBe(false);
    expect(wantsAiOperations('Chỉ đề xuất tạo công việc')).toBe(false);
    expect(wantsAiOperations('Only suggest create a task')).toBe(false);
    expect(wantsAiOperations('Đừng lưu dữ liệu')).toBe(false);
    expect(wantsAiOperations('Giúp tôi lên kế hoạch')).toBe(false);
    expect(wantsAiOperations('Tóm tắt báo cáo')).toBe(false);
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

  it('describes all operations and includes safety and Vietnam time in the provider prompt', () => {
    const prompt = aiOperationInstruction('2026-12-21', '18:30');
    expect(prompt).toContain('Asia/Ho_Chi_Minh'); expect(prompt).toContain('18:30'); expect(prompt).toContain('không tự thực hiện'); expect(prompt).toContain('task.create'); expect(prompt).toContain('savings.movement');
    expect(AI_CHAT_OPERATIONS_SCHEMA.properties.operations.items.properties.type.enum).toEqual(AI_OPERATION_TYPES);
  });
});
