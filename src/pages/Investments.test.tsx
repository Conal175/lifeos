import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Investments } from './Investments';

const data = vi.hoisted(() => ({ investments: [] as any[], update: vi.fn() }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: () => ({ data: data.investments, isLoading: false, addRecord: vi.fn(), updateRecord: data.update, deleteRecord: vi.fn(), error: null, mutationError: null, isSaving: false, refetch: vi.fn() }) }));

const investment = { id: 'asset', name: 'VNM', type: 'stock', quantity: 10, avgPrice: 100, currentPrice: 120 };
function mobile(value: boolean) { Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockImplementation(() => ({ matches: value, addEventListener: vi.fn(), removeEventListener: vi.fn() })) }); }
beforeEach(() => { data.investments = [investment]; data.update.mockReset(); data.update.mockResolvedValue(true); mobile(false); });
afterEach(() => { cleanup(); delete (window as any).matchMedia; });

describe('investment price editing', () => {
  it('does not write a price on each keystroke', async () => {
    render(<Investments />);
    fireEvent.change(screen.getByLabelText('Giá hiện tại: VNM'), { target: { value: '130' } });
    expect(data.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu giá: VNM' }));
    await waitFor(() => expect(data.update).toHaveBeenCalledWith({ id: 'asset', data: { currentPrice: 130 } }));
  });

  it('shows mobile cards and keeps price saving explicit', () => {
    mobile(true); render(<Investments />);
    expect(screen.getByRole('list', { name: 'Tài sản trên điện thoại' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.change(screen.getByLabelText('Giá hiện tại: VNM'), { target: { value: '125' } });
    expect(data.update).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Lưu giá: VNM' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
