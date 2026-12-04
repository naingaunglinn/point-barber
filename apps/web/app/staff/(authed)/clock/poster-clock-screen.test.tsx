// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { B3_TOKEN, recordOf, statusOf } from '../../../../test/attendance-fixtures';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json } from '../../../../test/render';

// add-attendance-clock task 5.4 (spec "The poster address opens the clock-in with its token" · P5-RULE-17 · D8 ·
// reading 19): `/clock?t=<token>` reads the token, drops it from the address with `history.replaceState`
// BEFORE the request, skips the scanner and starts. A signed-out visit is sent to sign-in by proxy.ts with the
// address as `return_to` (resolve-route.test.ts).
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/clock',
  useSearchParams: () => new URLSearchParams(),
}));
const { PosterClockScreen } = await import('./poster-clock-screen');

const fetchMock = vi.fn<typeof fetch>();
const getCurrentPosition = vi.fn((ok: (position: unknown) => void) =>
  ok({ coords: { latitude: 16.8004, longitude: 96.15, accuracy: 12 } }),
);
const addressesAtRequest: string[] = [];

beforeEach(() => {
  fetchMock.mockReset();
  addressesAtRequest.length = 0;
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(navigator, 'geolocation', {
    value: { getCurrentPosition, watchPosition: vi.fn() },
    configurable: true,
  });
  Object.defineProperty(navigator, 'permissions', {
    value: { query: vi.fn(async () => ({ state: 'granted' })) },
    configurable: true,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('add-attendance-clock · the poster address', () => {
  it('Scenario: The phone camera — the token leaves the address before the request, and the clock-in starts', async () => {
    window.history.replaceState(null, '', `/clock?t=${B3_TOKEN}`);
    routeFetch(fetchMock, {
      'GET /api/v1/me/attendance/status': json(200, statusOf()),
      'POST /api/v1/me/attendance/clock-in': () => {
        addressesAtRequest.push(`${window.location.pathname}${window.location.search}`);
        return json(201, recordOf());
      },
    });
    renderPos(<PosterClockScreen />);
    expect((await screen.findByTestId('clock-done')).textContent).toContain(
      'Clocked in 9:02 AM at Point 3.0',
    );
    expect(addressesAtRequest).toStrictEqual(['/clock']);
    expect(window.location.search).toBe('');
    expect(screen.queryByTestId('scanner')).toBeNull();
    const [, init] = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/clock-in')) ?? [];
    expect(JSON.parse(String(init?.body))).toMatchObject({ qr_token: B3_TOKEN });
  });

  it('Scenario: A token of the wrong shape — "not valid" at once, no request, and the way to scan', async () => {
    window.history.replaceState(null, '', '/clock?t=short');
    routeFetch(fetchMock, { 'GET /api/v1/me/attendance/status': json(200, statusOf()) });
    renderPos(<PosterClockScreen />);
    expect((await screen.findByTestId('clock-poster-invalid')).textContent).toBe(
      'This code is not valid.',
    );
    await screen.findByTestId('clock-in');
    expect(window.location.search).toBe('');
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it('Scenario: No token in the address — the ordinary clock screen', async () => {
    window.history.replaceState(null, '', '/clock');
    routeFetch(fetchMock, { 'GET /api/v1/me/attendance/status': json(200, statusOf()) });
    renderPos(<PosterClockScreen />);
    await waitFor(() => expect(screen.getByTestId('clock-in')).toBeTruthy());
  });
});
