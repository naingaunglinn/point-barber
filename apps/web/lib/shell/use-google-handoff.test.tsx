// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://app.point.test/login" }
import { challengeOf } from '@point/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { json, problem } from '../../test/render';
import { ME_QUERY_KEY } from '../session/use-me';

// add-android-shell task 2.3 — auth spec "The web hand-off keeps the verifier in memory and polls until
// it ends" (ADR-005 decision 4 · P1.AUTH.06 · design D7), with a fake clock, the fake bridge Capacitor
// injects and a fake API.
const replace = vi.hoisted(() => vi.fn<(url: string) => void>());
const assign = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
vi.mock('../session/navigate', () => ({ navigation: { assign } }));

const { useGoogleHandoff } = await import('./use-google-handoff');

const fetchMock = vi.fn<typeof fetch>();
const open = vi.fn<(options: { url: string }) => Promise<void>>();
const remove = vi.fn<() => Promise<void>>();
let deepLink: ((data: { url: string }) => void) | undefined;
let client: QueryClient;

const PENDING = () => json(202, { status: 'pending' });
const handoffCalls = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/handoff'));
const bodyOf = (call: number): Record<string, unknown> =>
  JSON.parse(String(handoffCalls()[call]?.[1]?.body ?? '{}')) as Record<string, unknown>;
const verifierOf = (call: number): string => String(bodyOf(call).verifier);
const CODE = 'c'.repeat(43);

function wrapper({ children }: Readonly<{ children: ReactNode }>) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  fetchMock.mockReset();
  fetchMock.mockImplementation(() => Promise.resolve(PENDING()));
  open.mockReset();
  open.mockResolvedValue(undefined);
  remove.mockReset();
  remove.mockResolvedValue(undefined);
  replace.mockReset();
  assign.mockReset();
  deepLink = undefined;
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('Capacitor', {
    isNativePlatform: () => true,
    Plugins: {
      Browser: { open },
      App: {
        addListener: (_event: string, listener: (data: { url: string }) => void) => {
          deepLink = listener;
          return Promise.resolve({ remove });
        },
      },
    },
  });
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function started(clientName: 'shell' | 'pwa' = 'shell') {
  const hook = renderHook(() => useGoogleHandoff(), { wrapper });
  await act(async () => {
    await hook.result.current.start(clientName);
  });
  return hook;
}

describe('add-android-shell · auth · The web hand-off keeps the verifier in memory and polls until it ends', () => {
  it('opens the start page outside the app with the challenge of the verifier it polls with', async () => {
    await started();
    await advance(2_000);
    expect(open).toHaveBeenCalledTimes(1);
    const url = new URL(open.mock.calls[0]?.[0].url ?? '');
    expect(url.pathname).toBe('/api/v1/auth/google/start');
    expect(url.searchParams.get('client')).toBe('shell');
    expect(url.searchParams.get('challenge')).toBe(await challengeOf(verifierOf(0)));
    expect(verifierOf(0)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.href).not.toContain(verifierOf(0));
  });

  it('Scenario: The poll schedule — every 2 s, the last poll at 5:00, nothing in web storage', async () => {
    const hook = await started();
    expect(handoffCalls()).toHaveLength(0);
    await advance(1_999);
    expect(handoffCalls()).toHaveLength(0);
    await advance(1);
    expect(handoffCalls()).toHaveLength(1);
    await advance(2_000);
    expect(handoffCalls()).toHaveLength(2);
    await advance(300_000 - 4_000 - 1);
    expect(handoffCalls()).toHaveLength(149);
    expect(hook.result.current.state).toStrictEqual({ kind: 'waiting' });
    await advance(1);
    expect(handoffCalls()).toHaveLength(150);
    await advance(60_000);
    expect(handoffCalls()).toHaveLength(150);
    expect(hook.result.current.state).toStrictEqual({ kind: 'expired' });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('every poll is the app’s own POST with the verifier and no other member', async () => {
    await started();
    await advance(2_000);
    const [url, init] = handoffCalls()[0] ?? [];
    expect(url).toBe('/api/v1/auth/handoff');
    expect(init).toMatchObject({ method: 'POST' });
    expect(Object.keys(JSON.parse(String(init?.body)) as object)).toStrictEqual(['verifier']);
    expect(init?.headers).toMatchObject({ 'X-Client': 'android-shell' });
  });

  it('Scenario: The deep link polls at once, with the one-time code it carries', async () => {
    await started();
    await advance(7_000);
    expect(handoffCalls()).toHaveLength(3);
    expect(bodyOf(2)).toStrictEqual({ verifier: verifierOf(0) });
    act(() => deepLink?.({ url: `point://auth/handoff?done=1&code=${CODE}` }));
    await advance(0);
    expect(handoffCalls()).toHaveLength(4);
    expect(bodyOf(3)).toStrictEqual({ verifier: verifierOf(0), code: CODE });
    // The ticks after the link carry it too.
    await advance(2_000);
    expect(bodyOf(4)).toStrictEqual({ verifier: verifierOf(0), code: CODE });
  });

  it('a deep link without a usable code polls without one', async () => {
    await started();
    act(() => deepLink?.({ url: 'point://auth/handoff?done=1&code=short' }));
    await advance(0);
    expect(bodyOf(0)).toStrictEqual({ verifier: verifierOf(0) });
  });

  it('a deep link of another address is ignored', async () => {
    await started();
    act(() => deepLink?.({ url: 'point://other/path' }));
    await advance(0);
    expect(handoffCalls()).toHaveLength(0);
  });

  it('a page that becomes visible polls at once; a hidden one does not', async () => {
    await started();
    await advance(1_000);
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(0);
    expect(handoffCalls()).toHaveLength(0);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(0);
    expect(handoffCalls()).toHaveLength(1);
  });

  it('keeps one request in flight: a slow answer is not overtaken by the next tick', async () => {
    let finish: (response: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    await started();
    await advance(10_000);
    expect(handoffCalls()).toHaveLength(1);
    await act(async () => {
      finish(PENDING());
      await Promise.resolve();
    });
    await advance(2_000);
    expect(handoffCalls().length).toBeGreaterThanOrEqual(2);
  });

  it('a 200 refreshes /me, goes to the home page and stops polling', async () => {
    const hook = await started();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    fetchMock.mockImplementationOnce(() => Promise.resolve(json(200, { user: { id: 'u' } })));
    await advance(2_000);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ME_QUERY_KEY });
    expect(replace).toHaveBeenCalledWith('/');
    expect(hook.result.current.state).toStrictEqual({ kind: 'idle' });
    await advance(10_000);
    expect(handoffCalls()).toHaveLength(1);
    expect(remove).toHaveBeenCalled();
  });

  it('a 401 ends the wait with the expired state and no more polls', async () => {
    const hook = await started();
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(json(401, problem(401, 'handoff_invalid'))),
    );
    await advance(2_000);
    expect(hook.result.current.state).toStrictEqual({ kind: 'expired' });
    await advance(10_000);
    expect(handoffCalls()).toHaveLength(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('a 429 ends the wait with the problem’s code and its retry_after', async () => {
    const hook = await started();
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(json(429, problem(429, 'rate_limited', { retry_after: 900 }))),
    );
    await advance(2_000);
    expect(hook.result.current.state).toStrictEqual({
      kind: 'refused',
      code: 'rate_limited',
      retryAfter: 900,
    });
  });

  it('a lost connection is tried again at the next tick', async () => {
    const hook = await started();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    await advance(2_000);
    await advance(2_000);
    expect(handoffCalls()).toHaveLength(2);
    expect(hook.result.current.state).toStrictEqual({ kind: 'waiting' });
  });

  it('pressing the button again starts over with a new verifier and ends the old polling', async () => {
    const hook = await started();
    await advance(2_000);
    await act(async () => {
      await hook.result.current.start('shell');
    });
    await advance(2_000);
    expect(open).toHaveBeenCalledTimes(2);
    expect(verifierOf(1)).not.toBe(verifierOf(0));
    expect(handoffCalls()).toHaveLength(2);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('client=pwa goes to the start page as a top-level navigation, with no bridge', async () => {
    vi.stubGlobal('Capacitor', undefined);
    await started('pwa');
    expect(open).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledTimes(1);
    const url = new URL(assign.mock.calls[0]?.[0] ?? '');
    expect(url.searchParams.get('client')).toBe('pwa');
    expect(url.searchParams.get('challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('leaving the screen stops the polling', async () => {
    const hook = await started();
    await advance(2_000);
    hook.unmount();
    await advance(10_000);
    expect(handoffCalls()).toHaveLength(1);
  });
});
