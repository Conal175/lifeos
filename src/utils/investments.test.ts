import { describe, expect, it } from 'vitest';
import { investmentMaturityDate, investmentMetrics, investmentTermFields, investmentValidation, isInterestInvestment, summarizeInvestments } from '../../shared/investments';

const deposit = { type: 'deposit', quantity: 1, avgPrice: 100000000, currentPrice: 100000000, principal: 100000000, annualRate: 5.5, startDate: '2026-01-01', maturityDate: '2026-12-31', interestReceived: 1000000 };

describe('investment calculations', () => {
  it('keeps market valuation and bank principal/received interest separate', () => {
    const stock = { type: 'stock', quantity: 10, avgPrice: 100, currentPrice: 120 };
    expect(investmentMetrics(stock, '2026-12-21')).toMatchObject({ capital: 1000, value: 1200, pnl: 200, pnlPercent: 20, received: 0, accrued: 0 });
    expect(investmentMetrics(deposit, '2026-07-01')).toMatchObject({ capital: 100000000, value: 101000000, pnl: 1000000, received: 1000000, accrued: 2727397.26, pendingAccrued: 1727397.26 });
    expect(summarizeInvestments([stock, deposit], '2026-07-01')).toMatchObject({ capital: 100001000, value: 101001200, pnl: 1000200, received: 1000000, pendingAccrued: 1727397.26 });
  });

  it('caps interest at maturity, handles future starts, and does not count projected interest as value', () => {
    expect(investmentMetrics(deposit, '2025-12-31')).toMatchObject({ accrued: 0, projected: 5484931.51, daysUntil: 365, value: 101000000 });
    expect(investmentMetrics(deposit, '2027-01-01')).toMatchObject({ accrued: 5484931.51, pendingAccrued: 4484931.51, daysUntil: -1 });
    expect(investmentMetrics({ ...deposit, type: 'bank_interest', principal: 0, avgPrice: 0, currentPrice: 0, interestReceived: 250 }, '2026-07-01')).toMatchObject({ capital: 0, value: 250, pnl: 250, received: 250, accrued: 0 });
  });

  it('clamps term months without drifting and validates deposit terms', () => {
    expect(investmentMaturityDate('2026-01-31', 1)).toBe('2026-02-28');
    expect(investmentMaturityDate('2024-01-31', 1)).toBe('2024-02-29');
    expect(investmentMaturityDate('2026-08-31', 6)).toBe('2027-02-28');
    expect(investmentValidation({ ...deposit, termMonths: 6 })).toContain('không khớp');
    expect(investmentValidation({ ...deposit, maturityDate: '2025-12-31' })).toContain('sau ngày gửi');
    expect(investmentValidation({ type: 'deposit', principal: 100 })).toContain('lãi suất');
    expect(investmentValidation({ type: 'bank_interest', interestReceived: 250 })).toBeNull();
    expect(isInterestInvestment('deposit')).toBe(true);
  });

  it('normalizes interest assets to one unit and clears optional fields', () => {
    expect(investmentTermFields({ type: 'bank_interest', principal: 0, interestReceived: 125, institution: ' Ngân hàng ' })).toEqual({ quantity: 1, avgPrice: 0, currentPrice: 0, principal: 0, annualRate: null, startDate: null, maturityDate: null, termMonths: null, interestReceived: 125, institution: 'Ngân hàng' });
  });
});
