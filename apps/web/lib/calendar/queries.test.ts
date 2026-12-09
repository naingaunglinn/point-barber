import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { calendarKeys } from './calendar.keys';
import {
  CALENDAR_LIVE,
  CALENDAR_NAMES,
  CALENDAR_REFETCH_MS,
  feedOptions,
  prefetchAdjacentDays,
  rosterOptions,
} from './queries';

// add-booking-calendar task 3.1 (tests first) — the LIVE + 5-minute policy of design D4 and the prefetch of the
// days beside the one on screen.

const API = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('../api/client', () => ({
  api: (path: string) => {
    API.calls.push(path);
    return Promise.resolve(
      path.startsWith('/calendar') ? { items: [] } : { items: [], leaves: [], closures: [] },
    );
  },
}));

afterEach(() => {
  API.calls.length = 0;
});

const day = { branch_id: 'b3', from: '2026-10-05', to: '2026-10-05' };

describe('add-booking-calendar · the calendar query policy', () => {
  it('the feed and the roster are never fresh and load again on mount, focus, reconnect and every 5 minutes', () => {
    expect(CALENDAR_REFETCH_MS).toBe(300_000);
    expect(CALENDAR_LIVE).toMatchObject({
      staleTime: 0,
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchInterval: 300_000,
      refetchIntervalInBackground: false,
    });
    // keepPreviousData: the old grid stays during a refetch (AD-RT-01).
    expect(typeof CALENDAR_LIVE.placeholderData).toBe('function');
  });

  it('the names are fresh for 5 minutes and load again on focus', () => {
    expect(CALENDAR_NAMES).toMatchObject({ staleTime: 300_000, refetchOnWindowFocus: true });
  });

  it('the options carry the key and ask the API for the range', async () => {
    expect(feedOptions(day).queryKey).toStrictEqual(calendarKeys.bookings(day));
    expect(rosterOptions(day).queryKey).toStrictEqual(calendarKeys.roster(day));
    await feedOptions({ ...day, include_cancelled: true }).queryFn();
    await rosterOptions({ ...day, employee_id: 'e4' }).queryFn();
    expect(API.calls).toStrictEqual([
      '/calendar/bookings?branch_id=b3&from=2026-10-05&to=2026-10-05&include_cancelled=true',
      '/schedule/shifts?branch_id=b3&employee_id=e4&from=2026-10-05&to=2026-10-05',
    ]);
  });

  it('prefetch loads the previous and the next day into the cache under their own keys', async () => {
    const client = new QueryClient();
    await prefetchAdjacentDays(client, day);
    const previous = { ...day, from: '2026-10-04', to: '2026-10-04' };
    const next = { ...day, from: '2026-10-06', to: '2026-10-06' };
    for (const params of [previous, next]) {
      expect(client.getQueryData(calendarKeys.bookings(params))).toStrictEqual([]);
      expect(client.getQueryData(calendarKeys.roster(params))).toBeDefined();
    }
    expect(client.getQueryData(calendarKeys.bookings(day))).toBeUndefined();
    expect(API.calls).toHaveLength(4);
  });
});
