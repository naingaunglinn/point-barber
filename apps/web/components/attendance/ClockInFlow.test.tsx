// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { B3_TOKEN, recordOf, statusOf } from '../../test/attendance-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';

// add-attendance-clock task 5.3 (spec "The clock-in screen explains, scans and answers" · AD-ATT-01 · AC4 · D9 ·
// D10 · "Location is taken only at clock-in and clock-out…"): the explanation, the scanner, the position, the
// answer, Clock out and the stale open record. The scanner is replaced by buttons that report what a camera
// would read; the browser's permissions and position are stubbed.
const scan = vi.hoisted(() => ({
  token: 'Qm9hcmRCM1Rva2VuLTAxMjM0NTY3ODlBQkNERUZHSEl',
  foreign: 'https://example.com/clock?t=Qm9hcmRCM1Rva2VuLTAxMjM0NTY3ODlBQkNERUZHSEl',
}));
vi.mock('./ClockScanner', async () => {
  const { Button } = await import('@point/ui');
  const labels = ['scan-ok', 'scan-foreign', 'scan-denied', 'scan-close'] as const;
  return {
    ClockScanner: (props: {
      onResult: (text: string) => void;
      onError: (kind: 'permission_denied') => void;
      onClose: () => void;
    }) => {
      const actions = [
        () => props.onResult(`${window.location.origin}/clock?t=${scan.token}`),
        () => props.onResult(scan.foreign),
        () => props.onError('permission_denied'),
        props.onClose,
      ];
      return (
        <div data-testid="scanner">
          {labels.map((label, index) => (
            <Button key={label} data-testid={label} onClick={actions[index]}>
              {label}
            </Button>
          ))}
        </div>
      );
    },
  };
});
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/me/clock',
  useSearchParams: () => new URLSearchParams(),
}));
const { ClockInFlow } = await import('./ClockInFlow');

const STATUS = 'GET /api/v1/me/attendance/status';
const CLOCK_IN = 'POST /api/v1/me/attendance/clock-in';
const CLOCK_OUT = 'POST /api/v1/me/attendance/clock-out';
const fetchMock = vi.fn<typeof fetch>();
const getCurrentPosition = vi.fn();
const watchPosition = vi.fn();
let permissions: Record<string, PermissionState | 'throws'>;

const AT_THE_DOOR = { coords: { latitude: 16.8004, longitude: 96.15, accuracy: 12 } };
const posted = (suffix: string) =>
  fetchMock.mock.calls.filter(
    ([url, init]) => String(url).endsWith(suffix) && init?.method === 'POST',
  );

beforeEach(() => {
  fetchMock.mockReset();
  getCurrentPosition.mockReset();
  getCurrentPosition.mockImplementation((ok: (position: unknown) => void) => ok(AT_THE_DOOR));
  watchPosition.mockReset();
  permissions = { camera: 'prompt', geolocation: 'prompt' };
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(navigator, 'geolocation', {
    value: { getCurrentPosition, watchPosition },
    configurable: true,
  });
  Object.defineProperty(navigator, 'permissions', {
    value: {
      query: vi.fn(async ({ name }: { name: string }) => {
        if (permissions[name] === 'throws') throw new TypeError('not supported');
        return { state: permissions[name] };
      }),
    },
    configurable: true,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const clockInClicked = async () => {
  fireEvent.click(await screen.findByTestId('clock-in'));
};
const scanned = async () => {
  fireEvent.click(await screen.findByTestId('scan-ok'));
};

describe('add-attendance-clock · Clock in', () => {
  it('Scenario: First clock-in — the explanation first, the camera and location prompts only after Continue', async () => {
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(<ClockInFlow />);
    await clockInClicked();
    const explain = await screen.findByTestId('clock-explain');
    expect(explain.textContent).toContain('Before you clock in');
    expect(screen.queryByTestId('scanner')).toBeNull();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    fireEvent.click(within(explain).getByRole('button'));
    expect(await screen.findByTestId('scanner')).toBeTruthy();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('Scenario: A permission the browser cannot tell (Safari camera) shows the explanation too', async () => {
    permissions = { camera: 'throws', geolocation: 'granted' };
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(<ClockInFlow />);
    await clockInClicked();
    expect(await screen.findByTestId('clock-explain')).toBeTruthy();
  });

  it('Scenario: Both permissions granted — the scanner opens at once (AC4)', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(<ClockInFlow />);
    await clockInClicked();
    expect(await screen.findByTestId('scanner')).toBeTruthy();
    expect(screen.queryByTestId('clock-explain')).toBeNull();
  });

  it('Scenario: A foreign code — error.qr_invalid, no request, the address is not opened', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(<ClockInFlow />);
    await clockInClicked();
    fireEvent.click(await screen.findByTestId('scan-foreign'));
    expect((await screen.findByTestId('clock-refused')).textContent).toContain(
      'This code is not valid.',
    );
    expect(posted('/clock-in')).toHaveLength(0);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    // Try again scans again.
    fireEvent.click(within(screen.getByTestId('clock-refused')).getByRole('button'));
    expect(await screen.findByTestId('scanner')).toBeTruthy();
  });

  it('Scenario: A scanned code — one position call, no watch, nothing stored, then "Clocked in 9:02 AM at Point 3.0"', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    routeFetch(fetchMock, {
      [STATUS]: json(200, statusOf()),
      [CLOCK_IN]: json(201, recordOf({ warnings: [{ code: 'late', params: { minutes: 12 } }] })),
    });
    renderPos(<ClockInFlow />);
    await clockInClicked();
    await scanned();
    const done = await screen.findByTestId('clock-done');
    expect(done.textContent).toContain('Clocked in 9:02 AM at Point 3.0');
    expect(screen.getByTestId('clock-warnings').textContent).toBe('Late 12 min');
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0]?.[2]).toStrictEqual({
      enableHighAccuracy: true,
      timeout: 15_000,
      maximumAge: 0,
    });
    expect(watchPosition).not.toHaveBeenCalled();
    expect(JSON.parse(String(posted('/clock-in')[0]?.[1]?.body))).toStrictEqual({
      qr_token: B3_TOKEN,
      latitude: 16.8004,
      longitude: 96.15,
      accuracy_meters: 12,
    });
    expect(setItem).not.toHaveBeenCalled();
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);
  });

  it('Scenario: Too far — the refusal with its numbers and Try again takes the position again', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    let answered = 0;
    routeFetch(fetchMock, {
      [STATUS]: json(200, statusOf()),
      [CLOCK_IN]: () => {
        answered += 1;
        return answered === 1
          ? json(
              422,
              problem(422, 'too_far', {
                context: {
                  distance_meters: 240,
                  radius_meters: 100,
                  branch_id: '0199a3f2-0000-7000-8001-0000000000b3',
                },
              }),
            )
          : json(201, recordOf());
      },
    });
    renderPos(<ClockInFlow />);
    await clockInClicked();
    await scanned();
    const refused = await screen.findByTestId('clock-refused');
    expect(refused.textContent).toContain(
      "You're 240 m from Point 3.0; you need to be within 100 m",
    );
    fireEvent.click(within(refused).getByRole('button'));
    expect(await screen.findByTestId('clock-done')).toBeTruthy();
    // The same code, a second position: no second scan.
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(posted('/clock-in')).toHaveLength(2);
  });

  it('Scenario: The previous branch is closed — its name and time under the success', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    routeFetch(fetchMock, {
      [STATUS]: json(200, statusOf()),
      [CLOCK_IN]: json(
        201,
        recordOf({
          warnings: [
            {
              code: 'previous_record_closed',
              params: {
                record_id: '0199a3f2-0000-7000-800b-000000000009',
                branch_id: '0199a3f2-0000-7000-8001-0000000000b1',
                clock_out_at: '2026-10-05T13:00:00+06:30',
              },
            },
          ],
        }),
      ),
    });
    renderPos(<ClockInFlow />);
    await clockInClicked();
    await scanned();
    await screen.findByTestId('clock-done');
    await waitFor(() =>
      expect(screen.getByTestId('clock-warnings').textContent).toBe('Point 1.0 closed at 1:00 PM'),
    );
  });

  it('Scenario: Location denied — the steps, no request', async () => {
    permissions = { camera: 'granted', geolocation: 'denied' };
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(<ClockInFlow />);
    await clockInClicked();
    // A blocked permission is not "granted": the explanation first, then the scan, then the steps.
    fireEvent.click(within(await screen.findByTestId('clock-explain')).getByRole('button'));
    await scanned();
    const denied = await screen.findByTestId('clock-location-denied');
    expect(denied.textContent).toContain('Location is blocked for this app.');
    expect(denied.textContent).toContain('Chrome: tap the icon left of the address');
    expect(denied.textContent).toContain('iPhone: Settings → Privacy & Security');
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(posted('/clock-in')).toHaveLength(0);
  });

  it('Scenario: The browser refuses the position at the moment of asking — the same screen; a timeout reads as imprecise', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    getCurrentPosition.mockImplementation((_ok: unknown, fail: (error: unknown) => void) =>
      fail({ code: 1, PERMISSION_DENIED: 1 }),
    );
    renderPos(<ClockInFlow />);
    await clockInClicked();
    await scanned();
    expect(await screen.findByTestId('clock-location-denied')).toBeTruthy();
    getCurrentPosition.mockImplementation((_ok: unknown, fail: (error: unknown) => void) =>
      fail({ code: 3, PERMISSION_DENIED: 1 }),
    );
    fireEvent.click(within(screen.getByTestId('clock-location-denied')).getByRole('button'));
    expect((await screen.findByTestId('clock-refused')).textContent).toContain(
      'Location not precise enough',
    );
    expect(posted('/clock-in')).toHaveLength(0);
  });

  it('Scenario: The camera is blocked — its own text', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(<ClockInFlow />);
    await clockInClicked();
    fireEvent.click(await screen.findByTestId('scan-denied'));
    expect((await screen.findByTestId('clock-camera-denied')).textContent).toContain(
      'The camera is blocked for this app.',
    );
  });

  it('Scenario: Manual-only mode — no button, the text of the mode', async () => {
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf({ manual_only: true })) });
    renderPos(<ClockInFlow />);
    expect((await screen.findByTestId('clock-manual-only')).textContent).toBe(
      'Clock-in is turned off. Your manager records your attendance.',
    );
    expect(screen.queryByTestId('clock-in')).toBeNull();
  });

  it('Scenario: The address of a poster — the token is used and the scanner is skipped', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    routeFetch(fetchMock, {
      [STATUS]: json(200, statusOf()),
      [CLOCK_IN]: json(201, recordOf()),
    });
    renderPos(<ClockInFlow token={B3_TOKEN} autoStart />);
    expect((await screen.findByTestId('clock-done')).textContent).toContain(
      'Clocked in 9:02 AM at Point 3.0',
    );
    expect(screen.queryByTestId('scanner')).toBeNull();
    expect(JSON.parse(String(posted('/clock-in')[0]?.[1]?.body))).toMatchObject({
      qr_token: B3_TOKEN,
    });
  });

  it('Scenario: A poster scanned while already clocked in — the "already clocked in" state', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    routeFetch(fetchMock, {
      [STATUS]: json(200, statusOf({ open_record: recordOf() })),
      [CLOCK_IN]: json(409, problem(409, 'already_clocked_in', { context: { record_id: 'x' } })),
    });
    renderPos(<ClockInFlow token={B3_TOKEN} autoStart />);
    expect((await screen.findByTestId('clock-refused')).textContent).toContain(
      "You're already clocked in at this branch.",
    );
    expect(posted('/clock-in')).toHaveLength(1);
  });

  it('Scenario: A replaced poster — the replaced text, and Try again scans', async () => {
    permissions = { camera: 'granted', geolocation: 'granted' };
    routeFetch(fetchMock, {
      [STATUS]: json(200, statusOf()),
      [CLOCK_IN]: json(422, problem(422, 'qr_revoked')),
    });
    renderPos(<ClockInFlow token={B3_TOKEN} autoStart />);
    const refused = await screen.findByTestId('clock-refused');
    expect(refused.textContent).toContain('This code was replaced. Scan the new code.');
    fireEvent.click(within(refused).getByRole('button'));
    expect(await screen.findByTestId('scanner')).toBeTruthy();
  });
});

describe('add-attendance-clock · Clock out and the stale record', () => {
  it('Scenario: An open record of today shows Clock out; one position, no QR, then "Clocked out 9:00 PM at Point 3.0"', async () => {
    permissions = { camera: 'prompt', geolocation: 'granted' };
    routeFetch(fetchMock, {
      [STATUS]: json(200, statusOf({ open_record: recordOf() })),
      [CLOCK_OUT]: json(
        200,
        recordOf({
          clock_out_at: '2026-10-05T21:00:00+06:30',
          clock_out_source: 1,
          warnings: [{ code: 'early_leave', params: { minutes: 30 } }],
        }),
      ),
    });
    renderPos(<ClockInFlow />);
    expect((await screen.findByTestId('clock-open')).textContent).toBe(
      'Clocked in 9:02 AM · Point 3.0',
    );
    expect(screen.queryByTestId('clock-in')).toBeNull();
    fireEvent.click(screen.getByTestId('clock-out'));
    expect((await screen.findByTestId('clock-done')).textContent).toContain(
      'Clocked out 9:00 PM at Point 3.0',
    );
    expect(screen.getByTestId('clock-warnings').textContent).toBe('Left 30 min early');
    expect(screen.queryByTestId('scanner')).toBeNull();
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(posted('/clock-out')[0]?.[1]?.body))).toStrictEqual({
      latitude: 16.8004,
      longitude: 96.15,
      accuracy_meters: 12,
    });
  });

  it('Scenario: An open record of an earlier date — Clock in with the stale-record reminder', async () => {
    routeFetch(fetchMock, {
      [STATUS]: json(
        200,
        statusOf({
          open_record: recordOf({
            business_date: '2026-10-03',
            clock_in_at: '2026-10-03T10:00:00+06:30',
          }),
        }),
      ),
    });
    renderPos(<ClockInFlow />);
    expect((await screen.findByTestId('clock-stale-open')).textContent).toBe(
      "You didn't clock out on 03/Oct/2026; it will be closed when you clock in.",
    );
    expect(screen.getByTestId('clock-in')).toBeTruthy();
    expect(screen.queryByTestId('clock-out')).toBeNull();
  });

  it('Scenario: 409 not_clocked_in after a Clock out — the status is read again and Clock in is shown', async () => {
    permissions = { camera: 'prompt', geolocation: 'granted' };
    let open = true;
    routeFetch(fetchMock, {
      [STATUS]: () => json(200, statusOf({ open_record: open ? recordOf() : null })),
      [CLOCK_OUT]: () => {
        open = false;
        return json(409, problem(409, 'not_clocked_in'));
      },
    });
    renderPos(<ClockInFlow />);
    fireEvent.click(await screen.findByTestId('clock-out'));
    expect((await screen.findByTestId('clock-not-clocked-in')).textContent).toBe(
      "You're not clocked in.",
    );
    expect(await screen.findByTestId('clock-in')).toBeTruthy();
    expect(screen.queryByTestId('clock-out')).toBeNull();
  });

  it('Scenario: Clock out too far from the branch — the refusal, the record stays open', async () => {
    permissions = { camera: 'prompt', geolocation: 'granted' };
    routeFetch(fetchMock, {
      [STATUS]: json(200, statusOf({ open_record: recordOf() })),
      [CLOCK_OUT]: json(
        422,
        problem(422, 'too_far', {
          context: {
            distance_meters: 240,
            radius_meters: 100,
            branch_id: '0199a3f2-0000-7000-8001-0000000000b3',
          },
        }),
      ),
    });
    renderPos(<ClockInFlow />);
    fireEvent.click(await screen.findByTestId('clock-out'));
    expect((await screen.findByTestId('clock-refused')).textContent).toContain(
      "You're 240 m from Point 3.0",
    );
  });

  it('Scenario: A status that cannot be read — the error with Retry, only while there is no data', async () => {
    routeFetch(fetchMock, { [STATUS]: json(500, problem(500, 'internal_error')) });
    renderPos(<ClockInFlow />);
    expect(await screen.findByTestId('clock-error')).toBeTruthy();
    expect(screen.queryByTestId('clock-in')).toBeNull();
  });
});
