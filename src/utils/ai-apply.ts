import { isAiDate, type AiSlot } from '../../shared/ai-actions';
import type { Event, Task } from '../types';
import { eventDate, eventTime, getEventOccurrence } from './calendar';
import { aiRecordId, findCalendarConflicts, normalizeAiTitle } from './ai-planning';

interface Refetch<T> { (): Promise<{ data?: T[]; error?: unknown }> }

export async function applyAiCalendarSlots(slots: AiSlot[], events: Event[], tasks: Task[], addEvent: (data: Record<string, unknown>) => Promise<boolean>, userId?: string, refetchEvents?: Refetch<Event>, refetchTasks?: Refetch<Task>): Promise<string> {
  if (!slots.length) return 'Không có khung giờ nào được chọn.';
  const [eventResult, taskResult] = await Promise.all([refetchEvents?.(), refetchTasks?.()]);
  if (eventResult?.error || taskResult?.error) throw new Error('Không thể kiểm tra lịch hiện tại. Vui lòng thử lại trước khi lưu.');
  const currentEvents = [...(eventResult?.data || events)]; const currentTasks = taskResult?.data || tasks;
  for (const [index, slot] of slots.entries()) {
    if (!slot.title?.trim() || !isAiDate(slot.date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot.start) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot.end) || slot.end <= slot.start) throw new Error('Khung giờ không hợp lệ. Vui lòng kiểm tra ngày và giờ bắt đầu/kết thúc.');
    if (slots.some((other, otherIndex) => otherIndex !== index && other.date === slot.date && slot.start < other.end && slot.end > other.start)) throw new Error('Các khung giờ bạn chọn bị trùng nhau. Hãy bỏ chọn một khung giờ.');
  }
  let saved = 0; let skipped = 0;
  for (const slot of slots) {
    const title = slot.title!.trim();
    const existing = currentEvents.find(event => normalizeAiTitle(event.title) === normalizeAiTitle(title) && getEventOccurrence(event, slot.date) && eventTime(event.startDate, '08:00') === slot.start && eventTime(event.endDate, '09:00') === slot.end && (eventDate(event.startDate) === slot.date || event.recurring));
    if (existing) { skipped++; continue; }
    const conflicts = findCalendarConflicts(currentEvents, currentTasks, slot);
    if (conflicts.length) throw new Error(`Không thể lưu: ${slot.start}–${slot.end} trùng ${conflicts.map(item => item.title).join(', ')}.`);
    const id = aiRecordId(`${userId || 'anonymous'}|calendar|${normalizeAiTitle(title)}|${slot.date}|${slot.start}|${slot.end}`);
    const data = { id, title, description: 'Khung giờ được xác nhận từ gợi ý AI.', startDate: `${slot.date}T${slot.start}`, endDate: `${slot.date}T${slot.end}`, color: '#6366f1', recurring: null };
    if (!await addEvent(data)) throw new Error('Không thể lưu một khung giờ. Các mục đã lưu sẽ không bị tạo lại khi thử lại.');
    currentEvents.push({ ...data, userId: userId || '' } as Event); saved++;
  }
  return `Đã lưu ${saved} sự kiện vào Lịch${skipped ? `; bỏ qua ${skipped} sự kiện đã có` : ''}.`;
}
