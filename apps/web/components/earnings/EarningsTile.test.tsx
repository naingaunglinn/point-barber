// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NO_PLAN, OCTOBER } from '../../test/earnings-fixtures';
import { meOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { ME_QUERY_KEY } from '../../lib/session/use-me';
import { json, problem } from '../../test/render';

// add-commission-estimate task 3.3 — "The Today screen shows the earnings tile only while the flag is ON" (AD-TODAY-01 item
// 6 · AD-DSH-01 · AD-PERM-05 · AD-STATE-01 / 03): no tile and no request with the flag OFF; today's sales and the month's
// estimate with "final at month end"; "No plan = no commission" for a barber with no plan; a failed load with Retry; the
// tile goes away when `/me/earnings` answers 403 `earnings_hidden`; both languages.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { EarningsTile } = await import('./EarningsTile');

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

describe('Today — the earnings tile', () => {
  it('Scenario: Flag OFF — no tile and no request', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/me/earnings': json(200, OCTOBER) });
    renderPos(<EarningsTile />, { me: meOf({ effective: { show_own_earnings: false } }) });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('earnings-tile')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Scenario: Flag ON — 25,000 today and the estimate 340,500 with "final at month end"', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/me/earnings': json(200, OCTOBER) });
    renderPos(<EarningsTile />, { me: on });
    expect((await screen.findByTestId('earnings-tile-today')).textContent).toBe('25,000 Ks');
    expect(screen.getByTestId('earnings-tile-estimate').textContent).toBe('340,500 Ks');
    expect(screen.getByTestId('earnings-tile').textContent).toContain('final at month end');
    expect(screen.getByTestId('earnings-tile').getAttribute('href')).toBe('/me/earnings');
  });

  it('Scenario: No plan — 6,000 and "No plan = no commission", no estimate', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/me/earnings': json(200, NO_PLAN) });
    renderPos(<EarningsTile />, { me: on });
    expect((await screen.findByTestId('earnings-tile-today')).textContent).toBe('6,000 Ks');
    expect(screen.getByTestId('earnings-tile-no-plan').textContent).toBe('No plan = no commission');
    expect(screen.queryByTestId('earnings-tile-estimate')).toBeNull();
  });

  it('Scenario: Myanmar — the amounts are written in kyat with the unit of the language', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/me/earnings': json(200, OCTOBER) });
    renderPos(<EarningsTile />, { me: on, locale: 'my' });
    expect((await screen.findByTestId('earnings-tile-today')).textContent).toBe('25,000 ကျပ်');
  });

  it('Scenario: The tile fails — the error with Retry; Retry loads it', async () => {
    let calls = 0;
    routeFetch(fetchMock, {
      'GET /api/v1/me/earnings': () => {
        calls += 1;
        return calls === 1 ? json(500, problem(500, 'internal_error')) : json(200, OCTOBER);
      },
    });
    renderPos(<EarningsTile />, { me: on });
    expect((await screen.findByTestId('earnings-error')).textContent).toContain(
      'Your earnings could not be loaded.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect((await screen.findByTestId('earnings-tile-today')).textContent).toBe('25,000 Ks');
  });

  it('Scenario: 403 earnings_hidden — no tile, and /me is marked to load again', async () => {
    routeFetch(fetchMock, {
      'GET /api/v1/me/earnings': json(403, problem(403, 'earnings_hidden')),
    });
    const { client } = renderPos(<EarningsTile />, { me: on });
    await waitFor(() => expect(client.getQueryState(ME_QUERY_KEY)?.isInvalidated).toBe(true));
    expect(screen.queryByTestId('earnings-tile')).toBeNull();
    expect(screen.queryByTestId('earnings-error')).toBeNull();
  });
});
