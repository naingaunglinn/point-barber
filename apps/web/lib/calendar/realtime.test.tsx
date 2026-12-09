// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderStaff } from '../../test/render';
import { FakeRealtimeClient } from '../realtime/client';
import { RealtimeProvider } from '../realtime/provider';
import { useRealtime } from '../realtime/use-realtime';
import { calendarKeys } from './calendar.keys';
import { calendarRealtimeMap } from './realtime';

// add-booking-calendar-views task 4.1 — spec "Calendar refetches on realtime events" (API-RT-03 · ADR-008 · AD-RT-01):
// a booking event refetches the feed of every view, a schedule or leave event the roster, a reconnect everything.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const BOOKING = '0199a3f2-0000-7000-8020-000000000001';
const KO_MIN_USER = '0199a3f2-0000-7000-8004-00000000e005';
const envelope = (event: string, data: Record<string, unknown> = {}) => ({
  event,
  at: '2026-10-05T11:06:00+06:30',
  branch_id: B3,
  entity_type: 'bookings',
  entity_id: BOOKING,
  actor_user_id: KO_MIN_USER,
  data,
});

const onBooking = vi.fn();
function Calendar() {
  useRealtime(calendarRealtimeMap({ onBooking }));
  return null;
}

afterEach(() => {
  cleanup();
  onBooking.mockReset();
});

function setup() {
  const fake = new FakeRealtimeClient();
  const client = new QueryClient();
  const invalidated: unknown[][] = [];
  vi.spyOn(client, 'invalidateQueries').mockImplementation((filters) => {
    invalidated.push([...(filters?.queryKey ?? [])]);
    return Promise.resolve();
  });
  renderStaff(
    <RealtimeProvider createClient={() => fake}>
      <Calendar />
    </RealtimeProvider>,
    { client },
  );
  return { fake, invalidated };
}

describe('The calendar map', () => {
  it.each(['booking.created', 'booking.updated'])(
    'Scenario: Ko Min books himself — %s invalidates the feed of every view and reaches the screen',
    (name) => {
      const { fake, invalidated } = setup();
      act(() => fake.emit(name, envelope(name)));
      expect(invalidated).toStrictEqual([[...calendarKeys.bookingsRoot]]);
      expect(onBooking).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['schedule.changed', 'leave.requested', 'leave.decided', 'leave.cancelled'])(
    'Scenario: A leave decision reaches the calendar — %s invalidates the roster, not the feed',
    (name) => {
      const { fake, invalidated } = setup();
      act(() => fake.emit(name, envelope(name)));
      expect(invalidated).toStrictEqual([[...calendarKeys.rosterRoot]]);
      expect(onBooking).not.toHaveBeenCalled();
    },
  );

  it('Scenario: The socket reconnects — the first connect after a drop invalidates the whole calendar', () => {
    const { fake, invalidated } = setup();
    act(() => fake.connected());
    expect(invalidated).toStrictEqual([]);
    act(() => fake.droppedByNetwork());
    act(() => fake.connected());
    expect(invalidated).toContainEqual([...calendarKeys.all]);
  });

  it('keeps the whole calendar as the safety net, and the keys are prefixes of the real keys', () => {
    const map = calendarRealtimeMap({ onBooking });
    expect(map.safetyNet).toStrictEqual([calendarKeys.all]);
    const feed = calendarKeys.bookings({ branch_id: B3, from: '2026-10-05', to: '2026-10-05' });
    expect(feed.slice(0, calendarKeys.bookingsRoot.length)).toStrictEqual([
      ...calendarKeys.bookingsRoot,
    ]);
    const roster = calendarKeys.roster({ branch_id: B3, from: '2026-10-05', to: '2026-10-05' });
    expect(roster.slice(0, calendarKeys.rosterRoot.length)).toStrictEqual([
      ...calendarKeys.rosterRoot,
    ]);
  });

  it('nothing is registered after unmount', () => {
    const fake = new FakeRealtimeClient();
    const view = renderStaff(
      <RealtimeProvider createClient={() => fake}>
        <Calendar />
      </RealtimeProvider>,
    );
    view.unmount();
    act(() => fake.emit('booking.created', envelope('booking.created')));
    expect(onBooking).not.toHaveBeenCalled();
  });
});
