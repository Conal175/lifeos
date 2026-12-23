import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SelfDevelopment } from './SelfDevelopment';

vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: () => ({ data: [], isLoading: false, addRecord: vi.fn(), updateRecord: vi.fn(), deleteRecord: vi.fn(), error: null, mutationError: null, isSaving: false, refetch: vi.fn() }) }));
afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); });

describe('self-development navigation', () => {
  it('opens the requested development tab from an AI result link', () => {
    window.history.replaceState({}, '', '/self-development?tab=activities'); render(<SelfDevelopment />);
    expect(screen.getByRole('button', { name: 'Tạo hoạt động' })).toBeTruthy();
  });

  it('separates habits, activities and goals and labels activity creation correctly', () => {
    render(<SelfDevelopment />);
    expect(screen.getByRole('button', { name: 'Tạo thói quen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tạo hoạt động' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Hoạt động/ }));
    expect(screen.getByRole('button', { name: 'Tạo hoạt động' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tạo thói quen' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Mục tiêu/ }));
    expect(screen.getByRole('button', { name: 'Tạo mục tiêu' })).toBeTruthy();
  });
});
