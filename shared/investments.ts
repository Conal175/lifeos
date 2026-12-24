export const INVESTMENT_TYPES = ['stock', 'crypto', 'gold', 'bond', 'fund', 'deposit', 'bank_interest', 'other'] as const;
export type InvestmentType = typeof INVESTMENT_TYPES[number];
export const INTEREST_INVESTMENT_TYPES = ['deposit', 'bank_interest'] as const;
export const isInterestInvestment = (type: string | undefined | null): boolean => type === 'deposit' || type === 'bank_interest';
export const investmentTypeLabel = (type: string): string => ({ stock: 'Cổ phiếu / Chứng khoán', crypto: 'Crypto', gold: 'Vàng', bond: 'Trái phiếu', fund: 'Chứng chỉ quỹ', deposit: 'Sổ tiết kiệm', bank_interest: 'Lãi ngân hàng', other: 'Khác' } as Record<string, string>)[type] || 'Khác';

export interface InvestmentTerms {
  principal?: number | null;
  annualRate?: number | null;
  startDate?: string | null;
  maturityDate?: string | null;
  termMonths?: number | null;
  interestReceived?: number | null;
  institution?: string | null;
}

export interface InvestmentValues extends InvestmentTerms {
  type: string;
  quantity?: number | null;
  avgPrice?: number | null;
  currentPrice?: number | null;
}

export interface InvestmentValidationInput extends InvestmentTerms {
  type?: string;
  quantity?: number | null;
  avgPrice?: number | null;
  currentPrice?: number | null;
}

const DAY = 86_400_000;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const precision = (value: number, places: number): boolean => Math.abs(value * 10 ** places - Math.round(value * 10 ** places)) <= Math.max(0.000001, Math.abs(value) * 1e-12);
const numeric = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0;
const round = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
export function investmentToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value || '').join('-');
}

export function isInvestmentDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(0); date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function utcDate(value: string): number { const [year, month, day] = value.split('-').map(Number); const date = new Date(0); date.setUTCFullYear(year, month - 1, day); date.setUTCHours(0, 0, 0, 0); return date.getTime(); }
function daysBetween(start: string, end: string): number { return Math.round((utcDate(end) - utcDate(start)) / DAY); }

export function investmentMaturityDate(start: string | null | undefined, months: number | null | undefined): string | null {
  if (!isInvestmentDate(start) || !finite(months) || !Number.isInteger(months) || months < 1 || months > 120) return null;
  const [year, month, day] = start.split('-').map(Number);
  const date = new Date(0); date.setUTCFullYear(year, month - 1 + months, 1); date.setUTCHours(0, 0, 0, 0);
  const last = new Date(0); last.setUTCFullYear(date.getUTCFullYear(), date.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, last.getUTCDate()));
  if (date.getUTCFullYear() > 9999) return null;
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function investmentValidation(data: InvestmentValidationInput): string | null {
  if (isInterestInvestment(data.type)) {
    if (data.principal !== undefined && data.principal !== null && (!finite(data.principal) || data.principal < 0 || data.principal > 1e15 || !precision(data.principal, 2))) return 'Tiền gửi phải từ 0 và tối đa 2 chữ số thập phân.';
    if (data.type === 'deposit' && (!finite(data.principal) || data.principal <= 0)) return 'Nhập số tiền gửi lớn hơn 0 cho sổ tiết kiệm.';
    if (data.annualRate !== undefined && data.annualRate !== null && (!finite(data.annualRate) || data.annualRate < 0 || data.annualRate > 100 || !precision(data.annualRate, 3))) return 'Lãi suất phải từ 0 đến 100%/năm, tối đa 3 chữ số thập phân.';
    if (data.type === 'deposit' && (data.annualRate === undefined || data.annualRate === null)) return 'Nhập lãi suất năm của sổ tiết kiệm (có thể là 0%).';
    if (data.interestReceived !== undefined && data.interestReceived !== null && (!finite(data.interestReceived) || data.interestReceived < 0 || data.interestReceived > 1e15 || !precision(data.interestReceived, 2))) return 'Lãi đã nhận phải từ 0 và tối đa 2 chữ số thập phân.';
    if (data.termMonths !== undefined && data.termMonths !== null && (!finite(data.termMonths) || !Number.isInteger(data.termMonths) || data.termMonths < 1 || data.termMonths > 120)) return 'Kỳ hạn phải từ 1 đến 120 tháng.';
    if (data.startDate !== undefined && data.startDate !== null && data.startDate !== '' && !isInvestmentDate(data.startDate)) return 'Ngày gửi không hợp lệ.';
    if (data.maturityDate !== undefined && data.maturityDate !== null && data.maturityDate !== '' && !isInvestmentDate(data.maturityDate)) return 'Ngày đáo hạn không hợp lệ.';
    if (data.institution !== undefined && data.institution !== null && (typeof data.institution !== 'string' || data.institution.length > 160)) return 'Tên ngân hàng tối đa 160 ký tự.';
    const start = data.startDate || null; const maturity = data.maturityDate || null;
    if (data.type === 'deposit' && !start) return 'Chọn ngày gửi của sổ tiết kiệm.';
    if (data.type === 'deposit' && !maturity) return 'Chọn ngày đáo hạn hoặc kỳ hạn của sổ tiết kiệm.';
    if (data.type === 'bank_interest' && !start && (data.annualRate !== undefined && data.annualRate !== null && data.annualRate > 0 || maturity || data.termMonths !== undefined && data.termMonths !== null)) return 'Nhập ngày gửi để tính lãi hoặc bỏ lãi suất/kỳ hạn nếu chỉ ghi lãi đã nhận.';
    if (start && maturity && maturity <= start) return 'Ngày đáo hạn phải sau ngày gửi.';
    if (start && maturity && data.termMonths && investmentMaturityDate(start, data.termMonths) !== maturity) return 'Ngày đáo hạn không khớp với kỳ hạn đã chọn.';
    return null;
  }
  if (data.quantity !== undefined && data.quantity !== null && (!finite(data.quantity) || data.quantity < 0 || data.quantity >= 1e12 || !precision(data.quantity, 8))) return 'Số lượng phải từ 0 và tối đa 8 chữ số thập phân.';
  for (const [field, label] of [[data.avgPrice, 'Giá vốn'], [data.currentPrice, 'Giá hiện tại']] as const) {
    if (field !== undefined && field !== null && (!finite(field) || field < 0 || field >= 1e12 || !precision(field, 8))) return `${label} phải từ 0 và tối đa 8 chữ số thập phân.`;
  }
  return null;
}

export function investmentPrincipal(investment: InvestmentValues): number {
  if (!isInterestInvestment(investment.type)) return 0;
  return numeric(investment.principal ?? investment.avgPrice);
}

export function investmentMetrics(investment: InvestmentValues, today = investmentToday()) {
  const interest = isInterestInvestment(investment.type);
  const principal = investmentPrincipal(investment);
  const received = interest ? numeric(investment.interestReceived) : 0;
  const quantity = numeric(investment.quantity); const buy = numeric(investment.avgPrice); const current = numeric(investment.currentPrice);
  const capital = interest ? principal : round(quantity * buy);
  const value = interest ? round(principal + received) : round(quantity * current);
  const pnl = round(value - capital);
  const start = investment.startDate || null; const maturity = investment.maturityDate || null;
  let accrued = 0; let projected = 0; let daysUntil: number | null = null;
  if (interest && start && isInvestmentDate(start) && finite(investment.annualRate)) {
    const rate = numeric(investment.annualRate);
    const accruedEnd = today && isInvestmentDate(today) ? today : null;
    const through = accruedEnd && (!maturity || accruedEnd < maturity) ? accruedEnd : maturity;
    if (through && isInvestmentDate(through) && through > start) accrued = round(principal * rate / 100 * daysBetween(start, through) / 365);
    if (maturity && isInvestmentDate(maturity) && maturity > start) projected = round(principal * rate / 100 * daysBetween(start, maturity) / 365);
    else projected = accrued;
  }
  if (interest && maturity && isInvestmentDate(maturity) && today && isInvestmentDate(today)) daysUntil = daysBetween(today, maturity);
  return { capital, value, pnl, pnlPercent: capital > 0 ? pnl / capital * 100 : 0, received, accrued, projected, pendingAccrued: Math.max(0, round(accrued - received)), pendingProjected: Math.max(0, round(projected - received)), daysUntil };
}

export function summarizeInvestments(investments: InvestmentValues[], today?: string) {
  const totals = investments.reduce((result, investment) => {
    const metrics = investmentMetrics(investment, today);
    result.capital += metrics.capital; result.value += metrics.value; result.pnl += metrics.pnl;
    result.received += metrics.received; result.pendingAccrued += metrics.pendingAccrued; result.pendingProjected += metrics.pendingProjected;
    return result;
  }, { capital: 0, value: 0, pnl: 0, received: 0, pendingAccrued: 0, pendingProjected: 0 });
  for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] = round(totals[key]);
  return { ...totals, pnlPercent: totals.capital > 0 ? totals.pnl / totals.capital * 100 : 0 };
}

export function investmentTermFields(input: InvestmentValidationInput): InvestmentTerms & { quantity: number; avgPrice: number; currentPrice: number } {
  const principal = numeric(input.principal);
  return { quantity: 1, avgPrice: principal, currentPrice: principal, principal, annualRate: input.annualRate ?? null, startDate: input.startDate || null, maturityDate: input.maturityDate || null, termMonths: input.termMonths ?? null, interestReceived: numeric(input.interestReceived), institution: input.institution?.trim() || null };
}
