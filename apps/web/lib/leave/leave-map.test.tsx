// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LeaveStatus } from '@point/shared';

import { renderStaff } from '../../test/render';
import { FakeRealtimeClient } from '../realtime/client';
import { RealtimeProvider } from '../realtime/provider';
import { useRealtime } from '../realtime/use-realtime';
import { LEAVE_REALTIME_MAP } from './leave-map';
import { leaveKeys } from './leave.keys';

// add-leave-requests task 6.7 — design D10 (AD-PERF-03 · AD-RT-01):
// each `leave.*` event invalidates the Team › Leave and My leave lists and the drawer's leave and affected bookings; the
// safety net holds the same three prefixes. A fake socket event, as the counts map's test.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const LEAVE = '0199a3f2-0000-7000-8019-000000000001';
const EMPLOYEE = '0199a3f2-0000-7000-8002-000000000001';
const envelope = (event: string) => ({
  event,
  at: '2026-10-05T10:05:00+06:30',
  branch_id: null,
  entity_type: 'leaves',
  entity_id: LEAVE,
  actor_user_id: null,
  data: {
    leave_id: LEAVE,
    employee_id: EMPLOYEE,
    status: LeaveStatus.PENDING,
    start_date: '2026-10-08',
    end_date: '2026-10-08',
  },
});

function Screen() {
  useRealtime(LEAVE_REALTIME_MAP);
  return null;
}

afterEach(cleanup);

function setup() {
  const fake = new FakeRealtimeClient();
  const client = new QueryClient();
  const invalidated: unknown[][] = [];
  vi.spyOn(client, 'invalidateQueries').mockImplementation((filters) => {
    invalidated.push([...(filters?.queryKey ?? [])]);
    return Promise.resolve();
  });
  const view = renderStaff(
    <RealtimeProvider createClient={() => fake}>
      <Screen />
    </RealtimeProvider>,
    { client },
  );
  return { fake, invalidated, view };
}

describe('The leave map', () => {
  it.each(['leave.requested', 'leave.decided', 'leave.cancelled'])(
    'Scenario: %s — both lists and the drawer’s reads are invalidated',
    (name) => {
      const { fake, invalidated } = setup();
      act(() => fake.emit(name, envelope(name)));
      expect(invalidated).toStrictEqual([
        [...leaveKeys.team],
        [...leaveKeys.mine],
        [...leaveKeys.one],
      ]);
    },
  );

  it('keeps the same three prefixes as its safety net, and does nothing after unmount', () => {
    const { fake, invalidated, view } = setup();
    expect(LEAVE_REALTIME_MAP.safetyNet).toStrictEqual([
      leaveKeys.team,
      leaveKeys.mine,
      leaveKeys.one,
    ]);
    view.unmount();
    act(() => fake.emit('leave.decided', envelope('leave.decided')));
    expect(invalidated).toStrictEqual([]);
  });
});
