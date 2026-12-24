export const SAVINGS_ROUTE = '/investments';
export const SAVINGS_TAB_PATH = `${SAVINGS_ROUTE}?tab=savings`;
export const INVESTMENTS_TAB_PATH = `${SAVINGS_ROUTE}?tab=investments`;
export const SAVINGS_CREATE_PATH = `${SAVINGS_TAB_PATH}&new=1`;
export const INVESTMENTS_CREATE_PATH = `${INVESTMENTS_TAB_PATH}&new=1`;

export type SavingsTab = 'overview' | 'savings' | 'investments';

export function getSavingsTab(value: string | null): SavingsTab {
  return value === 'savings' || value === 'investments' ? value : 'overview';
}

export function savingsTabPath(tab: SavingsTab): string {
  return tab === 'savings' ? SAVINGS_TAB_PATH : tab === 'investments' ? INVESTMENTS_TAB_PATH : SAVINGS_ROUTE;
}

export function legacySavingsSearch(search: string): string {
  const params = new URLSearchParams(search);
  params.set('tab', 'savings');
  return `?${params.toString()}`;
}
