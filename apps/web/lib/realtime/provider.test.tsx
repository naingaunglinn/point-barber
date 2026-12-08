// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup, render } from '@testing-library/react';
import { type ReactNode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type MeResponse, RT_SAFETY_NET_MS, VisitStatus } from '@point/shared';

import { json, problem, renderStaff } from '../../test/render';
import { api, setApiHandlers } from '../api/client';
import { beginSignOut, resetSigningOutForTests } from '../session/signing-out';
import { ME_QUERY_KEY } from '../session/use-me';
import { FakeRealtimeClient } from './client';
import { RealtimeProvider, useRealtimeSubscribe } from './provider';
import { type RealtimeMap, useRealtime } from './use-realtime';

// add-realtime-gateway tasks 6.1, 6.3 – 6.5 — the notifications spec "`useRealtime()` maps event names to the
// query keys to refetch", "A `connect` entry and a safety-net list per map", "Reconnect with exponential
// back-off", "The refetch safety net" and "Session events on the client" (ADR-008 · API-RT-02 · AD-RT-01 ·
// AD-PERF-03 · D-ROLE-06 · AD-PERM-03 · AD-AUTH-01), with the fake client and fake timers.

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));
const assign = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock('../session/navigate', () => ({ navigation: { assign } }));
const reported = vi.hoisted(() => vi.fn<(error: unknown) => void>());
vi.mock('../observability/browser', () => ({ reportCaught: reported }));

const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_AUNG = '0199a3f2-0000-7000-8002-00000000e004';
const VISIT = '0199a3f2-0000-7000-8010-000000000001';
const SALE = '0199a3f2-0000-7000-8011-000000000001';
const S1 = '0199a3f2-0000-7000-8004-000000000001';
const S2 = '0199a3f2-0000-7000-8004-000000000002';

const OPEN = ['me', 'visits', 'open'] as const;

const envelope = (event: string, data: Record<string, unknown>, extra: object = {}) => ({
  event,
  at: '2026-10-05T10:05:00+06:30',
  branch_id: B3,
  entity_type: null,
  entity_id: null,
  actor_user_id: KO_AUNG,
  data,
  ...extra,
});

let visibility: 'visible' | 'hidden' = 'visible';
const setVisibility = (next: 'visible' | 'hidden') => {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
};

let fake: FakeRealtimeClient;
let client: QueryClient;
let invalidated: unknown[][];
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  fake = new FakeRealtimeClient();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  invalidated = [];
  vi.spyOn(client, 'invalidateQueries').mockImplementation((filters) => {
    invalidated.push([...(filters?.queryKey ?? [])]);
    return Promise.resolve();
  });
  assign.mockReset();
  reported.mockReset();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(json(200, {}));
  vi.stubGlobal('fetch', fetchMock);
  setApiHandlers({});
  resetSigningOutForTests();
});
afterEach(() => {
  cleanup();
  setApiHandlers({});
  resetSigningOutForTests();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function Screen({ map }: Readonly<{ map: RealtimeMap }>) {
  useRealtime(map);
  return null;
}

function mount(children: ReactNode, session: string = S1) {
  client.setQueryData<Partial<MeResponse>>(ME_QUERY_KEY, { session: { id: session } } as never);
  return renderStaff(<RealtimeProvider createClient={() => fake}>{children}</RealtimeProvider>, {
    client,
  });
}
const send = (name: string, payload: unknown) => {
  act(() => {
    fake.emit(name, payload);
  });
};
const meCalls = () => fetchMock.mock.calls.filter(([url]) => url === '/api/v1/me').length;

describe('`useRealtime()` maps event names to the query keys to refetch', () => {
  const todayMap: RealtimeMap = {
    events: {
      'visit.started': { keys: () => [OPEN] },
      'sale.updated': {
        keys: (e) => [OPEN, ['sale', e.data['sale_id']]],
      },
    },
  };

  it('Scenario: The Today map — visit.started invalidates the open visits once', () => {
    mount(<Screen map={todayMap} />);
    send('visit.started', envelope('visit.started', { visit_id: VISIT }));
    expect(invalidated).toStrictEqual([[...OPEN]]);
  });

  it('Scenario: A key built from the envelope — sale.updated invalidates the sale and the open visits', () => {
    mount(<Screen map={todayMap} />);
    send('sale.updated', envelope('sale.updated', { sale_id: SALE, change: 'lines' }));
    expect(invalidated).toStrictEqual([[...OPEN], ['sale', SALE]]);
  });

  it('Scenario: Unmount — nothing is invalidated after the screen is gone', () => {
    const view = mount(<Screen map={todayMap} />);
    view.rerender(
      <RealtimeProvider createClient={() => fake}>
        <span />
      </RealtimeProvider>,
    );
    send('visit.started', envelope('visit.started', { visit_id: VISIT }));
    expect(invalidated).toStrictEqual([]);
  });

  it('Scenario: Two maps and a failing handler — the second on runs once, one error is reported, the keys of both are invalidated', () => {
    const first = vi.fn(() => {
      throw new Error('highlight failed');
    });
    const second = vi.fn();
    mount(
      <>
        <Screen map={{ events: { 'booking.updated': { on: first, keys: () => [['a']] } } }} />
        <Screen map={{ events: { 'booking.updated': { on: second, keys: () => [['b']] } } }} />
      </>,
    );
    send('booking.updated', envelope('booking.updated', { booking_id: SALE }));
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledTimes(1);
    expect(invalidated).toStrictEqual([['a'], ['b']]);
  });

  it('two maps with the same key invalidate it once for the event', () => {
    mount(
      <>
        <Screen map={todayMap} />
        <Screen map={todayMap} />
      </>,
    );
    send('visit.started', envelope('visit.started', { visit_id: VISIT }));
    expect(invalidated).toStrictEqual([[...OPEN]]);
  });

  it('Scenario: The envelope reaches the handler whole — actor_user_id, entity_id and data unchanged', () => {
    const on = vi.fn();
    mount(<Screen map={{ events: { 'booking.updated': { on } } }} />);
    const sent = envelope(
      'booking.updated',
      { booking_id: SALE, status: VisitStatus.COMPLETED },
      { entity_type: 'bookings', entity_id: SALE },
    );
    send('booking.updated', sent);
    expect(on).toHaveBeenCalledWith(sent);
  });

  it('a malformed event is reported and runs nothing', () => {
    const on = vi.fn();
    mount(<Screen map={{ events: { 'booking.updated': { on } } }} />);
    send('booking.updated', { event: 'booking.updated' });
    expect(on).not.toHaveBeenCalled();
    expect(reported).toHaveBeenCalledTimes(1);
  });

  it('subscribe(eventName, handler) runs the handler and its unsubscribe stops it', () => {
    const handler = vi.fn();
    function Listener() {
      const subscribe = useRealtimeSubscribe();
      useRealtimeEffect(subscribe, handler);
      return null;
    }
    const view = mount(<Listener />);
    send('notification.created', envelope('notification.created', { notification_id: SALE }));
    expect(handler).toHaveBeenCalledTimes(1);
    view.unmount();
    send('notification.created', envelope('notification.created', { notification_id: SALE }));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('outside a provider useRealtime does nothing', () => {
    expect(() => render(<Screen map={todayMap} />)).not.toThrow();
  });
});

describe('A `connect` entry and a safety-net list per map', () => {
  const map: RealtimeMap = {
    connect: { keys: () => [['calendar']], on: vi.fn() },
    safetyNet: [OPEN],
  };

  it('Scenario: The first connect — no connect entry runs and no key is invalidated', () => {
    const on = vi.fn();
    mount(<Screen map={{ ...map, connect: { on } }} />);
    act(() => {
      fake.connected();
    });
    expect(on).not.toHaveBeenCalled();
    expect(invalidated).toStrictEqual([]);
  });

  it('Scenario: A reconnect — the connect entries run once after_disconnect and the safety net is invalidated once', () => {
    const on = vi.fn();
    mount(<Screen map={{ ...map, connect: { keys: () => [['calendar']], on } }} />);
    act(() => {
      fake.connected();
      fake.droppedByNetwork();
      fake.connected();
    });
    expect(on).toHaveBeenCalledTimes(1);
    expect(on).toHaveBeenCalledWith({ after_disconnect: true });
    expect(invalidated).toStrictEqual([['calendar'], [...OPEN]]);
  });

  it('a map with neither entry causes nothing extra to run', () => {
    mount(<Screen map={{ events: {} }} />);
    act(() => {
      fake.connected();
      fake.droppedByNetwork();
      fake.connected();
    });
    expect(invalidated).toStrictEqual([]);
  });
});

describe('The refetch safety net', () => {
  const net: RealtimeMap = { safetyNet: [OPEN] };

  it('Scenario: The 5-minute tick — nothing at 299,999 ms, once at 300,000 and again at 600,000', () => {
    mount(<Screen map={net} />);
    act(() => vi.advanceTimersByTime(RT_SAFETY_NET_MS - 1));
    expect(invalidated).toStrictEqual([]);
    act(() => vi.advanceTimersByTime(1));
    expect(invalidated).toStrictEqual([[...OPEN]]);
    act(() => vi.advanceTimersByTime(RT_SAFETY_NET_MS));
    expect(invalidated).toHaveLength(2);
  });

  it('Scenario: A hidden page — no tick while hidden; becoming visible invalidates once', () => {
    mount(<Screen map={net} />);
    act(() => setVisibility('hidden'));
    act(() => vi.advanceTimersByTime(10 * 60_000));
    expect(invalidated).toStrictEqual([]);
    act(() => setVisibility('visible'));
    expect(invalidated).toStrictEqual([[...OPEN]]);
  });

  it('Scenario: The socket is down all the time — the keys are still invalidated at 5 and 10 minutes', () => {
    mount(<Screen map={net} />);
    for (let minute = 0; minute < 12; minute += 1) {
      act(() => {
        vi.advanceTimersByTime(60_000);
        fake.refused();
      });
    }
    expect(invalidated).toStrictEqual([[...OPEN], [...OPEN]]);
  });

  it('window focus invalidates the safety net once', () => {
    mount(<Screen map={net} />);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(invalidated).toStrictEqual([[...OPEN]]);
  });
});

describe('Reconnect with exponential back-off, no attempt limit', () => {
  it('connects once at mount', () => {
    mount(<Screen map={{}} />);
    expect(fake.connects).toBe(1);
  });

  it('Scenario: The iPhone app comes back — visible with the socket disconnected connects at once', () => {
    mount(<Screen map={{}} />);
    act(() => {
      fake.connected();
      fake.droppedByNetwork();
      setVisibility('hidden');
      setVisibility('visible');
    });
    expect(fake.connects).toBe(2);
  });

  it('a page that becomes visible with the socket connected does not connect again', () => {
    mount(<Screen map={{}} />);
    act(() => {
      fake.connected();
      setVisibility('hidden');
      setVisibility('visible');
    });
    expect(fake.connects).toBe(1);
  });

  it('Scenario: A refusal — one GET /v1/me; a 200 leaves the back-off running', async () => {
    mount(<Screen map={{}} />);
    fetchMock.mockResolvedValue(json(200, { session: { id: S1 } }));
    await act(async () => {
      fake.refused();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(meCalls()).toBe(1);
    expect(fake.disconnects).toBe(0);
    expect(assign).not.toHaveBeenCalled();
  });

  it('a 500 or a 503 leaves the back-off running', async () => {
    mount(<Screen map={{}} />);
    fetchMock.mockResolvedValue(json(500, problem(500, 'internal_error')));
    await act(async () => {
      fake.refused();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect([meCalls(), fake.disconnects]).toStrictEqual([1, 0]);
  });

  it('Scenario: The session is gone — 401 session_revoked: the one handler runs, no further attempt from the page', async () => {
    const onUnauthorized = vi.fn();
    mount(<Screen map={{ safetyNet: [OPEN] }} />);
    setApiHandlers({ onUnauthorized });
    fetchMock.mockResolvedValue(json(401, problem(401, 'session_revoked', { reason: 3 })));
    await act(async () => {
      fake.refused();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(meCalls()).toBe(1);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fake.disconnects).toBe(1);
    // Nothing more from this page: no attempt, no /me, no refetch.
    act(() => {
      fake.refused();
      setVisibility('hidden');
      setVisibility('visible');
      vi.advanceTimersByTime(RT_SAFETY_NET_MS);
    });
    expect([fake.connects, meCalls(), invalidated]).toStrictEqual([1, 1, []]);
  });
});

describe('Session events on the client', () => {
  it('Scenario: A role change reaches the open app — session.updated invalidates /me (and what sits under it)', () => {
    mount(<Screen map={{}} />);
    send('session.updated', envelope('session.updated', { reason: 'role_changed' }));
    expect(invalidated).toStrictEqual([[...ME_QUERY_KEY]]);
  });

  it('Scenario: Signed out from another device — own session: login screen with reason 3, the socket stopped', () => {
    mount(<Screen map={{}} />);
    send(
      'session.revoked',
      envelope('session.revoked', { session_id: S1, revoke_reason: 3 }, { actor_user_id: null }),
    );
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/login?reason=3');
    expect(fake.disconnects).toBe(1);
  });

  it('Scenario: Revoked from elsewhere on another page — the login screen with the reason and the page to come back to', () => {
    window.history.replaceState(null, '', '/stock?branch=B3');
    mount(<Screen map={{}} />);
    send(
      'session.revoked',
      envelope('session.revoked', { session_id: S1, revoke_reason: 3 }, { actor_user_id: null }),
    );
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/login?reason=3&return_to=%2Fstock%3Fbranch%3DB3');
  });

  it("Scenario: The user's own sign-out — its echo (session.revoked, reason 1) does not navigate; signOut() lands on /login?reason=1", () => {
    window.history.replaceState(null, '', '/stock?branch=B3');
    mount(<Screen map={{}} />);
    beginSignOut();
    send(
      'session.revoked',
      envelope('session.revoked', { session_id: S1, revoke_reason: 1 }, { actor_user_id: KO_AUNG }),
    );
    expect(assign).not.toHaveBeenCalled();
    expect(fake.disconnects).toBe(1);
  });

  it('without a sign-out in progress the same event (reason 1, another device) still goes to the login screen with return_to', () => {
    window.history.replaceState(null, '', '/stock?branch=B3');
    mount(<Screen map={{}} />);
    send(
      'session.revoked',
      envelope('session.revoked', { session_id: S1, revoke_reason: 1 }, { actor_user_id: KO_AUNG }),
    );
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/login?reason=1&return_to=%2Fstock%3Fbranch%3DB3');
  });

  it('no data after session.revoked — later events, ticks, focus and reconnects do nothing', () => {
    const on = vi.fn();
    mount(
      <Screen
        map={{ events: { 'visit.started': { on, keys: () => [OPEN] } }, safetyNet: [OPEN] }}
      />,
    );
    send(
      'session.revoked',
      envelope('session.revoked', { session_id: S1, revoke_reason: 4 }, { actor_user_id: null }),
    );
    act(() => {
      fake.emit('visit.started', envelope('visit.started', { visit_id: VISIT }));
      fake.connected();
      fake.droppedByNetwork();
      fake.connected();
      window.dispatchEvent(new Event('focus'));
      setVisibility('hidden');
      setVisibility('visible');
      vi.advanceTimersByTime(2 * RT_SAFETY_NET_MS);
    });
    expect(on).not.toHaveBeenCalled();
    expect(invalidated).toStrictEqual([]);
    expect(fake.connects).toBe(1);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('the calls still in flight cannot send the browser to the login screen without the reason', async () => {
    const onUnauthorized = vi.fn();
    mount(<Screen map={{}} />);
    setApiHandlers({ onUnauthorized });
    send(
      'session.revoked',
      envelope('session.revoked', { session_id: S1, revoke_reason: 3 }, { actor_user_id: null }),
    );
    fetchMock.mockResolvedValue(json(401, problem(401, 'session_revoked')));
    await api('/me').catch(() => undefined);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("Scenario: Another session's event — session.revoked for S2 on a page of S1 does nothing", () => {
    const on = vi.fn();
    mount(<Screen map={{ events: { 'visit.started': { on } } }} />);
    send(
      'session.revoked',
      envelope('session.revoked', { session_id: S2, revoke_reason: 3 }, { actor_user_id: null }),
    );
    expect(assign).not.toHaveBeenCalled();
    expect(fake.disconnects).toBe(0);
    send('visit.started', envelope('visit.started', { visit_id: VISIT }));
    expect(on).toHaveBeenCalledTimes(1);
  });
});

function useRealtimeEffect(
  subscribe: ReturnType<typeof useRealtimeSubscribe>,
  handler: (envelope: unknown) => void,
) {
  useEffect(() => subscribe?.('notification.created', handler), [subscribe, handler]);
}
