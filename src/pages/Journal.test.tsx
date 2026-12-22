import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JournalPage } from './Journal';
import { requestAiAction } from '../lib/ai';

const entries = [
  { id: 'open', userId: 'user', date: '2026-12-21', content: 'Đoạn công khai', mood: 3, attachments: [], locked: false },
  { id: 'locked', userId: 'user', date: '2026-12-20', content: 'Đoạn bí mật', mood: 3, attachments: [], locked: true },
];
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: (table: string) => ({ data: table === 'journal' ? entries : [], isLoading: false, addRecord: vi.fn(), updateRecord: vi.fn(), deleteRecord: vi.fn(), error: null, mutationError: null, isSaving: false, refetch: vi.fn() }) }));
vi.mock('../lib/ai', () => ({ requestAiAction: vi.fn() }));

afterEach(() => { cleanup(); vi.mocked(requestAiAction).mockReset(); });

describe('Journal AI privacy', () => {
  it('locks new entries by default and only enables AI after explicit unlocking', () => {
    render(<JournalPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Viết nhật ký' }));
    expect((screen.getByRole('button', { name: 'Hỏi AI về đoạn đã chọn' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText('Theo dõi sức khỏe & quyền riêng tư'));
    fireEvent.click(screen.getByLabelText('Khóa nhật ký (không gửi AI)'));
    expect((screen.getByRole('button', { name: 'Hỏi AI về đoạn đã chọn' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('does not offer AI on locked entries and never fills an unlocked entry automatically', () => {
    const { container } = render(<JournalPage />);
    const locked = container.querySelector('[data-journal-entry="locked"]') as HTMLElement;
    const unlocked = container.querySelector('[data-journal-entry="open"]') as HTMLElement;
    expect(within(locked).queryByRole('button', { name: 'Hỏi AI về đoạn' })).toBeNull();
    expect(within(locked).getByText('Đã khóa')).toBeTruthy();
    fireEvent.click(within(unlocked).getByRole('button', { name: 'Hỏi AI về đoạn' }));
    expect((screen.getByLabelText('Chỉ đoạn nhật ký bạn chọn') as HTMLTextAreaElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi cho AI' }));
    expect(screen.getByRole('alert').textContent).toContain('Hãy chọn hoặc dán đoạn');
    expect(requestAiAction).not.toHaveBeenCalled();
  });
});
