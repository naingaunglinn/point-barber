// @vitest-environment jsdom
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  B3,
  BOOKINGS,
  BRANCHES_URL,
  HNIN_ME,
  LEAVE_TYPES_URL,
  MONDAY_FEED_FOR_HNIN,
  MONDAY_ROSTER,
  PAID_LEAVE,
  PICKER,
  BRANCHES,
  urls,
} from '../../../../test/fixtures/calendar';
import { FakeRealtimeClient } from '../../../../lib/realtime/client';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json } from '../../../../test/render';
import { mockViewport } from '../../../../test/viewport';

// add-booking-calendar-views tasks 4.2 and 4.3 — spec "Calendar highlights other people's changes …" and "Calendar hands
// an outside change to the open booking drawer" (AD-RT-02 · AD-A11Y-04 · AD-VIS-09): another person's change to a
// booking is drawn with `bg-accent` for 2,000 ms and read by the polite live region; the viewer's own change is not
// marked; a website booking (no actor) is. Monday 05/Oct/2026 at Point 3.0, the clock at 11:05 AM.
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/calendar',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { CalendarScreen } = await import('./calendar-screen');

const NOW = '2026-10-05T11:05:00+06:30';
const KO_MIN_USER = '0199a3f2-0000-7000-8004-00000000e005';
const fetchMock = vi.fn<typeof fetch>();

const envelope = (event: string, bookingId: string, actor: string | null) => ({
  event,
  at: '2026-10-05T11:06:00+06:30',
  branch_id: B3,
  entity_type: 'bookings',
  entity_id: bookingId,
  actor_user_id: actor,
  data: {},
});

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  search.current = `branch=${B3}&date=2026-10-05`;
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  const u = urls('2026-10-05');
  routeFetch(fetchMock, {
    [u.feed]: json(200, { items: MONDAY_FEED_FOR_HNIN }),
    [u.roster]: json(200, MONDAY_ROSTER),
    [u.names]: json(200, { items: PICKER }),
    [LEAVE_TYPES_URL]: json(200, { items: [PAID_LEAVE] }),
    [BRANCHES_URL]: json(200, { items: [BRANCHES.B1, BRANCHES.B3] }),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const block = (id: string): HTMLElement =>
  document.querySelector(`[data-booking="${id}"]`) as HTMLElement;
const marked = (id: string): boolean => block(id).querySelector('.bg-accent') !== null;

async function open() {
  const fake = new FakeRealtimeClient();
  renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW, realtime: fake });
  await screen.findByTestId('calendar-grid');
  return fake;
}

describe('The highlight of another person’s change', () => {
  it('Scenario: Ko Min changes a booking — the block is marked for 2,000 ms, then plain', async () => {
    const fake = await open();
    expect(marked(BOOKINGS.su.id as string)).toBe(false);
    act(() =>
      fake.emit(
        'booking.updated',
        envelope('booking.updated', BOOKINGS.su.id as string, KO_MIN_USER),
      ),
    );
    await waitFor(() => expect(marked(BOOKINGS.su.id as string)).toBe(true));
    await waitFor(() => expect(marked(BOOKINGS.su.id as string)).toBe(false), { timeout: 3500 });
  });

  it('Scenario: Ma Hnin’s own change is not marked', async () => {
    const fake = await open();
    act(() =>
      fake.emit(
        'booking.updated',
        envelope('booking.updated', BOOKINGS.su.id as string, HNIN_ME.user.id),
      ),
    );
    expect(marked(BOOKINGS.su.id as string)).toBe(false);
    expect(screen.getByTestId('calendar-live').textContent).toBe('');
  });

  it('Scenario: A website booking has no staff actor — it is marked like another person’s', async () => {
    const fake = await open();
    act(() =>
      fake.emit('booking.created', envelope('booking.created', BOOKINGS.su.id as string, null)),
    );
    await waitFor(() => expect(marked(BOOKINGS.su.id as string)).toBe(true));
  });

  it('the polite live region reads the time and the customer of the changed booking', async () => {
    const fake = await open();
    const live = screen.getByTestId('calendar-live');
    expect(live.getAttribute('aria-live')).toBe('polite');
    act(() =>
      fake.emit(
        'booking.updated',
        envelope('booking.updated', BOOKINGS.su.id as string, KO_MIN_USER),
      ),
    );
    await waitFor(() => expect(live.textContent).toBe('Calendar updated: 10:00 AM, Ma Su'));
  });
});
