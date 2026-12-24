import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { LegacyReportsRedirect, Reports } from './Reports';

function Destination() { const location = useLocation(); return <><h1>Dashboard</h1><output data-testid="destination">{location.pathname}{location.search}{location.hash}</output></>; }
afterEach(cleanup);

describe('legacy reports route', () => {
  it('redirects to the single dashboard and preserves a deep link', () => {
    render(<MemoryRouter initialEntries={['/reports?period=year#finance-overview']}><Routes><Route path="/reports" element={<LegacyReportsRedirect />} /><Route path="/dashboard" element={<Destination />} /></Routes></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.getByTestId('destination').textContent).toBe('/dashboard?period=year#finance-overview');
  });

  it('keeps the old component export as an alias to the same redirect', () => {
    expect(Reports).toBe(LegacyReportsRedirect);
  });
});
