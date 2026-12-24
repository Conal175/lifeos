import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: mocks.from }) }));
let fetchUserData: typeof import('./supabase').fetchUserData; let fromDbFormat: typeof import('./supabase').fromDbFormat; let insertData: typeof import('./supabase').insertData;

beforeAll(async () => { vi.stubEnv('VITE_SUPABASE_URL', 'https://supabase.test'); vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon'); ({ fetchUserData, fromDbFormat, insertData } = await import('./supabase')); });
beforeEach(() => mocks.from.mockReset());
afterAll(() => vi.unstubAllEnvs());

describe('Supabase finance data', () => {
  it('paginates full transaction history in stable date/id order', async () => {
    const ranges: number[][] = []; const orders: string[] = [];
    mocks.from.mockImplementation(() => ({ select: () => ({ eq: () => ({ order: (field: string) => { orders.push(field); return { order: (second: string) => { orders.push(second); return { range: async (start: number, end: number) => { ranges.push([start, end]); return { data: start === 0 ? Array.from({ length: 500 }, (_, index) => ({ id: `t${index}`, user_id: 'u', type: 'income', amount: 1, category: 'A', date: '2020-01-01' })) : [{ id: 'old', user_id: 'u', type: 'expense', amount: 2, category: 'A', date: '2019-01-01' }], error: null }; } }; } }; } }) }) }));
    const rows = await fetchUserData<any>('transactions', 'u');
    expect(rows).toHaveLength(501); expect(rows[500]).toMatchObject({ id: 'old', userId: 'u' }); expect(ranges).toEqual([[0, 499], [500, 999]]); expect(orders).toEqual(['date', 'id', 'date', 'id']);
  });

  it('paginates full journal history, keeps duplicate days, and defaults missing privacy to locked', async () => {
    const ranges: number[][] = []; const orders: string[] = [];
    mocks.from.mockImplementation(() => ({ select: () => ({ eq: () => { const query = { order: (field: string) => { orders.push(field); return query; }, range: async (start: number, end: number) => { ranges.push([start, end]); return { data: start === 0 ? Array.from({ length: 500 }, (_, index) => ({ id: `j${index}`, user_id: 'u', date: '2026-12-21', created_at: '2026-12-21T10:00:00Z', mood: 3, is_private: false })) : [{ id: 'old', user_id: 'u', date: '2019-01-01', mood: null, is_private: null }], error: null }; } }; return query; } }) }));
    const rows = await fetchUserData<any>('journal', 'u');
    expect(rows).toHaveLength(501); expect(rows[500]).toMatchObject({ id: 'old', userId: 'u', mood: null, locked: true }); expect(rows[0]).toMatchObject({ mood: 3, locked: false }); expect(ranges).toEqual([[0, 499], [500, 999]]); expect(orders).toEqual(['date', 'created_at', 'id', 'date', 'created_at', 'id']);
  });

  it('maps optional transaction time without changing the calendar date', async () => {
    const row = fromDbFormat('transactions', { id: 't', user_id: 'u', type: 'expense', amount: '50000', category: 'Ăn uống', date: '2026-12-21', transaction_time: '18:42:17' });
    expect(row).toMatchObject({ userId: 'u', amount: 50000, date: '2026-12-21', time: '18:42:17', tags: [] }); expect(row).not.toHaveProperty('transaction_time');
    const insert = vi.fn((_data: Record<string, unknown>) => ({ select: () => ({ maybeSingle: async () => ({ data: { id: 't' }, error: null }) }) })); mocks.from.mockReturnValue({ insert });
    await insertData('transactions', { id: 't', userId: 'u', type: 'expense', amount: 50000, category: 'Ăn uống', date: '2026-12-21', time: '18:42:17' });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ transaction_time: '18:42:17', date: '2026-12-21' })); expect(insert.mock.calls[0][0]).not.toHaveProperty('time');
  });

  it('defaults legacy debt balances whose paid amount or completion flag is null', () => {
    expect(fromDbFormat('debts', { id: 'd1', user_id: 'u', person: 'An', type: 'owe', amount: '500', paid_amount: null, completed: null })).toMatchObject({ userId: 'u', amount: 500, paidAmount: 0, completed: false });
    expect(fromDbFormat('debts', { id: 'd2', user_id: 'u', person: 'Bình', type: 'owe', amount: '500', paid_amount: null, completed: true })).toMatchObject({ paidAmount: 500, completed: true });
    expect(fromDbFormat('debts', { id: 'd3', user_id: 'u', person: 'Cúc', type: 'owed', amount: '500', paid_amount: '200', completed: false })).toMatchObject({ paidAmount: 200, completed: false });
  });

  it('maps deposit fields and writes canonical interest values', async () => {
    const row = fromDbFormat('investments', { id: 'i', user_id: 'u', name: 'Sổ', type: 'deposit', quantity: '1', buy_price: '100', current_price: '100', principal: '100', annual_rate: '5.5', start_date: '2026-01-01', maturity_date: '2026-07-01', term_months: '6', interest_received: '2.5', institution: 'Ngân hàng' });
    expect(row).toMatchObject({ userId: 'u', quantity: 1, avgPrice: 100, currentPrice: 100, principal: 100, annualRate: 5.5, startDate: '2026-01-01', maturityDate: '2026-07-01', termMonths: 6, interestReceived: 2.5, institution: 'Ngân hàng' });
    const insert = vi.fn(() => ({ select: () => ({ maybeSingle: async () => ({ data: { id: 'i' }, error: null }) }) })); mocks.from.mockReturnValue({ insert });
    await insertData('investments', { id: 'i', userId: 'u', name: 'Sổ', type: 'deposit', quantity: 1, avgPrice: 100, currentPrice: 100, principal: 100, annualRate: 5.5, startDate: '2026-01-01', maturityDate: '2026-07-01', termMonths: 6, interestReceived: 2.5, institution: 'Ngân hàng' });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'u', buy_price: 100, current_price: 100, annual_rate: 5.5, start_date: '2026-01-01', maturity_date: '2026-07-01', term_months: 6, interest_received: 2.5 }));
  });
});
