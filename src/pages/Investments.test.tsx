import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Investments } from './Investments';

const data = vi.hoisted(() => ({ investments: [] as any[], update: vi.fn(), add: vi.fn(), remove: vi.fn() }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ user: { id: 'user' } }) }));
vi.mock('../hooks/useData', () => ({ useTableData: () => ({ data: data.investments, isLoading: false, addRecord: data.add, updateRecord: data.update, deleteRecord: data.remove, error: null, mutationError: null, isSaving: false, refetch: vi.fn() }) }));

const investment = { id: 'asset', name: 'VNM', type: 'stock', quantity: 10, avgPrice: 100, currentPrice: 120 };
function mobile(value: boolean) { Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockImplementation(() => ({ matches: value, addEventListener: vi.fn(), removeEventListener: vi.fn() })) }); }
beforeEach(() => { data.investments = [investment]; data.update.mockReset(); data.update.mockResolvedValue(true); data.add.mockReset(); data.add.mockResolvedValue(true); data.remove.mockReset(); data.remove.mockResolvedValue(true); mobile(false); });
afterEach(() => { cleanup(); delete (window as any).matchMedia; });

describe('investment price editing', () => {
  it('does not write a price on each keystroke', async () => {
    render(<Investments />);
    fireEvent.change(screen.getByLabelText('Giá hiện tại: VNM'), { target: { value: '130' } });
    expect(data.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu giá: VNM' }));
    await waitFor(() => expect(data.update).toHaveBeenCalledWith({ id: 'asset', data: { currentPrice: 130 } }));
  });

  it('creates a deposit with a term-derived maturity and canonical principal fields', async () => {
    render(<Investments />);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm tài sản' }));
    fireEvent.change(screen.getByLabelText('Tên tài sản'), { target: { value: 'Sổ 6 tháng' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sổ tiết kiệm' }));
    fireEvent.change(screen.getByLabelText('Tiền gửi (₫) *'), { target: { value: '100000000' } });
    fireEvent.change(screen.getByLabelText('Lãi suất năm (%) *'), { target: { value: '5.5' } });
    fireEvent.change(screen.getByLabelText('Ngày gửi *'), { target: { value: '2026-01-31' } });
    fireEvent.change(screen.getByLabelText('Kỳ hạn (tháng, tùy chọn)'), { target: { value: '6' } });
    expect((screen.getByLabelText('Ngày đáo hạn *') as HTMLInputElement).value).toBe('2026-07-31');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mới' }));
    await waitFor(() => expect(data.add).toHaveBeenCalledWith(expect.objectContaining({ name: 'Sổ 6 tháng', type: 'deposit', principal: 100000000, quantity: 1, avgPrice: 100000000, currentPrice: 100000000, annualRate: 5.5, startDate: '2026-01-31', maturityDate: '2026-07-31', termMonths: 6 })));
  });

  it('keeps legacy zero-quantity assets editable', async () => {
    data.investments = [{ ...investment, quantity: 0 }];
    render(<Investments />);
    fireEvent.click(screen.getByRole('button', { name: 'Sửa tài sản: VNM' }));
    expect((screen.getByLabelText('Số lượng') as HTMLInputElement).value).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật' }));
    await waitFor(() => expect(data.update).toHaveBeenCalledWith(expect.objectContaining({ id: 'asset', data: expect.objectContaining({ quantity: 0 }) })));
  });

  it('filters interest assets and records cumulative received interest explicitly', async () => {
    data.investments = [investment, { id: 'bank', name: 'Lãi tài khoản', type: 'bank_interest', quantity: 1, avgPrice: 0, currentPrice: 0, principal: 0, interestReceived: 100 }];
    render(<Investments />);
    fireEvent.click(screen.getByRole('button', { name: 'Ngân hàng & sổ tiết kiệm' }));
    expect(screen.queryByRole('row', { name: /VNM/ })).toBeNull();
    expect(screen.getByRole('row', { name: /Lãi tài khoản/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ghi lãi đã nhận: Lãi tài khoản' }));
    fireEvent.change(screen.getByLabelText('Tổng lãi đã nhận (₫)'), { target: { value: '250' } });
    expect(data.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lãi đã nhận' }));
    await waitFor(() => expect(data.update).toHaveBeenCalledWith({ id: 'bank', data: { interestReceived: 250 } }));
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
