// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://app.point.test/login" }
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { json, problem, renderStaff } from '../../../test/render';

// add-android-shell task 2.4 — auth spec "Continue with Google uses the hand-off in the app and in the
// installed iPhone app" (AD-LOGIN-01 · AD-PWA-02 · ADR-005 · reading 1): the choice is made by what the
// page can see, never by the user agent.
const replace = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace }),
  usePathname: () => '/login',
  useSearchParams: () => new URLSearchParams(),
}));
const assign = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock('../../../lib/session/navigate', () => ({ navigation: { assign } }));

const { LoginScreen } = await import('./login-screen');
// The API client loads the shell code on demand, the first time a request is sent from inside a shell
// (FE-PERF-01). Loading it here, once, before any test, makes that import a cache hit: the 429 case then
// no longer depends on how long the first transform of the module takes on a loaded machine.
await import('../../../lib/shell/get-shell');

const fetchMock = vi.fn<typeof fetch>();
const open = vi.fn<(options: { url: string }) => Promise<void>>();
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  fetchMock.mockReset();
  fetchMock.mockImplementation(() => Promise.resolve(json(202, { status: 'pending' })));
  open.mockReset();
  open.mockResolvedValue(undefined);
  assign.mockReset();
  replace.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'standalone');
});

/** Presses the button and lets the hook finish its start (the challenge is made by Web Crypto, in real time). */
const press = async (done: () => boolean = () => true) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId('login-google'));
    for (let turn = 0; turn < 200 && !done(); turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  });
};

describe('add-android-shell · auth · Continue with Google uses the hand-off in the app and in the installed iPhone app', () => {
  it('Scenario: Ko Aung in the Android app — the system browser gets the shell start page, the app polls', async () => {
    vi.stubGlobal('Capacitor', {
      isNativePlatform: () => true,
      Plugins: { Browser: { open } },
    });
    renderStaff(<LoginScreen />);
    await press(() => open.mock.calls.length > 0);
    expect(assign).not.toHaveBeenCalled();
    const url = new URL(open.mock.calls[0]?.[0].url ?? '');
    expect(url.origin + url.pathname).toBe('https://app.point.test/api/v1/auth/google/start');
    expect(url.searchParams.get('client')).toBe('shell');
    expect(url.searchParams.get('challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await advance(2_000);
    expect(
      fetchMock.mock.calls.some(([address]) => String(address).endsWith('/auth/handoff')),
    ).toBe(true);
  });

  it('Scenario: Ko Thura in the installed iPhone app — a top-level navigation with client=pwa', async () => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    renderStaff(<LoginScreen />);
    await press(() => assign.mock.calls.length > 0);
    expect(open).not.toHaveBeenCalled();
    const url = new URL(assign.mock.calls[0]?.[0] ?? '');
    expect(url.pathname).toBe('/api/v1/auth/google/start');
    expect(url.searchParams.get('client')).toBe('pwa');
    expect(url.searchParams.get('challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('Scenario: Chrome is unchanged — the redirect with return_to, no client, no challenge, no poll', async () => {
    renderStaff(<LoginScreen returnTo="/?branch=B3" />);
    await press();
    expect(assign).toHaveBeenCalledWith('/api/v1/auth/google/start?return_to=%2F%3Fbranch%3DB3');
    await advance(10_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Safari in a tab (navigator.standalone false) keeps the redirect', async () => {
    Object.defineProperty(navigator, 'standalone', { value: false, configurable: true });
    renderStaff(<LoginScreen />);
    await press();
    expect(assign).toHaveBeenCalledWith('/api/v1/auth/google/start');
  });

  it('the user agent decides nothing: an Android user agent without the bridge keeps the redirect', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Linux; Android 14) Chrome/129',
    );
    renderStaff(<LoginScreen />);
    await press();
    expect(assign).toHaveBeenCalledWith('/api/v1/auth/google/start');
    expect(open).not.toHaveBeenCalled();
  });

  it('a 401 shows the expired message and leaves the button usable; the next press starts over', async () => {
    vi.stubGlobal('Capacitor', {
      isNativePlatform: () => true,
      Plugins: { Browser: { open } },
    });
    renderStaff(<LoginScreen />);
    await press(() => open.mock.calls.length > 0);
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(json(401, problem(401, 'handoff_invalid'))),
    );
    await advance(2_000);
    expect(screen.getByTestId('login-handoff-expired').textContent).toBe(
      'This sign-in did not finish. Tap Continue with Google to start again.',
    );
    expect(screen.getByTestId('login-google').hasAttribute('disabled')).toBe(false);
    await press(() => open.mock.calls.length > 1);
    expect(open).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('login-handoff-expired')).toBeNull();
  });

  it('a 429 shows the rate-limit text of the problem', async () => {
    vi.stubGlobal('Capacitor', {
      isNativePlatform: () => true,
      Plugins: { Browser: { open } },
    });
    renderStaff(<LoginScreen />);
    await press(() => open.mock.calls.length > 0);
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(json(429, problem(429, 'rate_limited', { retry_after: 900 }))),
    );
    await advance(2_000);
    // The poll's request names its client first through the shell code, already loaded above: a few turns of
    // the event loop, bounded, never a wait on a file transform.
    for (
      let turn = 0;
      turn < 200 && screen.queryByTestId('login-handoff-refused') === null;
      turn += 1
    ) {
      await act(async () => {
        await new Promise((resolve) => setImmediate(resolve));
      });
    }
    expect(screen.getByTestId('login-handoff-refused').textContent).toBe(
      'Please wait 900 seconds and try again.',
    );
  });
});
