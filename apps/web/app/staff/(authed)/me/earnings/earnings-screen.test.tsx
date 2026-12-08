// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIRST_TIER, NO_PLAN, OCTOBER, SEPTEMBER } from '../../../../../test/earnings-fixtures';
import { meOf } from '../../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';

// add-commission-estimate task 3.5 — "My earnings is a screen of the user menu and the More list, hidden while the flag is
// OFF" (AD-NAV-07 · AD-DSH-01 · AD-PERM-02 · AD-STATE-04 · CE2): the October figures, September after stepping back (32,000
// and the final 4,800), no Next on the current month, the no-plan state, the 403 page by URL with the flag OFF; both languages.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/me/earnings',
  useSearchParams: () => new URLSearchParams(),
}));
const { EarningsScreen } = await import('./earnings-screen');

const fetchMock = vi.fn<typeof fetch>();
const on = meOf({ effective: { show_own_earnings: true } });
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('My earnings', () => {
  it('Scenario: the October figures — 25,000, 2,265,000, 340,500, the top tier and no Next month', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/me/earnings?month=2026-10': json(200, OCTOBER) });
    renderPos(<EarningsScreen />, { me: on });
    expect((await screen.findByTestId('earnings-today')).textContent).toBe('25,000 Ks');
    expect(screen.getByTestId('earnings-month').textContent).toBe('2,265,000 Ks');
    expect(screen.getByTestId('earnings-commissionable').textContent).toBe('2,265,000 Ks');
    expect(screen.getByTestId('earnings-estimate').textContent).toBe('340,500 Ks');
    expect(screen.getByTestId('earnings-summary').textContent).toContain('final at month end');
    expect(screen.getByTestId('earnings-current-tier').textContent).toBe('Current tier: 20%');
    expect(screen.queryByTestId('earnings-next-tier')).toBeNull();
    expect(screen.queryByTestId('earnings-next')).toBeNull();
    expect(screen.getByTestId('earnings-month-label').textContent).toBe('2026-10');
  });

  it('Scenario: the first tier shows the next tier and the amount to go', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/me/earnings?month=2026-10': json(200, FIRST_TIER) });
    renderPos(<EarningsScreen />, { me: on });
    expect((await screen.findByTestId('earnings-next-tier')).textContent).toBe(
      'Next tier: 20% from 2,250,000 Ks',
    );
    expect(screen.getByTestId('earnings-remaining').textContent).toBe('2,231,000 Ks to go');
  });

  it('Scenario: Previous month — September 32,000 with the final panel 4,800; Next month returns', async () => {
    routeFetch(fetchMock, {
      'GET /api/v1/me/earnings?month=2026-10': json(200, OCTOBER),
      'GET /api/v1/me/earnings?month=2026-09': json(200, SEPTEMBER),
    });
    renderPos(<EarningsScreen />, { me: on });
    await screen.findByTestId('earnings-today');
    fireEvent.click(screen.getByTestId('earnings-previous'));
    expect((await screen.findByTestId('earnings-final')).textContent).toContain('4,800 Ks');
    expect(screen.getByTestId('earnings-month').textContent).toBe('32,000 Ks');
    expect(screen.getByTestId('earnings-month-label').textContent).toBe('2026-09');
    fireEvent.click(screen.getByTestId('earnings-next'));
    expect((await screen.findByTestId('earnings-estimate')).textContent).toBe('340,500 Ks');
  });

  it('Scenario: No plan — "No plan = no commission" in place of the estimate', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/me/earnings?month=2026-10': json(200, NO_PLAN) });
    renderPos(<EarningsScreen />, { me: on });
    expect((await screen.findByTestId('earnings-no-plan')).textContent).toBe(
      'No plan = no commission',
    );
    expect(screen.queryByTestId('earnings-estimate')).toBeNull();
  });

  it('Scenario: Direct URL with the flag OFF — the 403 page and no request', async () => {
    routeFetch(fetchMock, {});
    renderPos(<EarningsScreen />, { me: meOf({ effective: { show_own_earnings: false } }) });
    expect(await screen.findByTestId('earnings-forbidden')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Scenario: Myanmar — the title and the amounts come from the language file', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/me/earnings?month=2026-10': json(200, OCTOBER) });
    renderPos(<EarningsScreen />, { me: on, locale: 'my' });
    expect((await screen.findByTestId('earnings-today')).textContent).toBe('25,000 ကျပ်');
    expect(screen.getByRole('heading', { name: 'ကိုယ့်ဝင်ငွေ' })).toBeTruthy();
  });
});
