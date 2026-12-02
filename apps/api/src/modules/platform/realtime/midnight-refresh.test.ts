import type { Logger } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Clock } from '../../../common/clock/clock.js';
import { InMemoryRealtimePublisher } from './in-memory-publisher.js';
import { MidnightRoomRefresher, nextMidnightMmt } from './midnight-refresh.js';
import type { RefreshResult } from './publisher.js';

// add-realtime-gateway task 3.9 — the recompute at 00:00 Myanmar time (RT-10 · design D7a), with fake timers
// and the fixed clock. The rooms of real sockets are checked in test/realtime-rooms.int.test.ts.
class NowClock extends Clock {
  override now(): Date {
    return new Date(Date.now());
  }
}

class Publisher extends InMemoryRealtimePublisher {
  failing = new Set<string>();
  override refreshUser(userId: string): Promise<RefreshResult> {
    this.refreshedUsers.push(userId);
    return Promise.resolve({
      sockets: 1,
      joined: 0,
      left: this.failing.has(userId) ? 0 : 1,
      failed: this.failing.has(userId),
    });
  }
}

const lines: { fields: Record<string, unknown>; message: string }[] = [];
const log = {
  info: (fields: Record<string, unknown>, message: string) => lines.push({ fields, message }),
  error: (fields: Record<string, unknown>, message: string) => lines.push({ fields, message }),
} as unknown as Logger;
const mmt = (local: string) => new Date(`${local}+06:30`);

let publisher: Publisher;
let refresher: MidnightRoomRefresher;
beforeEach(() => {
  vi.useFakeTimers();
  lines.length = 0;
  publisher = new Publisher();
  refresher = new MidnightRoomRefresher(publisher, new NowClock(), log);
});
afterEach(() => {
  refresher.stop();
  vi.useRealTimers();
});

describe('nextMidnightMmt', () => {
  it.each([
    ['2026-10-05T23:59:59', '2026-10-06T00:00:00+06:30'],
    ['2026-10-05T00:00:00', '2026-10-06T00:00:00+06:30'],
    ['2026-10-31T12:00:00', '2026-11-01T00:00:00+06:30'],
  ])('%s → %s', (now, next) => {
    expect(nextMidnightMmt(mmt(now)).toISOString()).toBe(
      mmt(next.replace('+06:30', '')).toISOString(),
    );
  });

  it('is 17:30:00 UTC of the day before — the Myanmar date, not the UTC date', () => {
    expect(nextMidnightMmt(new Date('2026-10-05T17:29:59Z')).toISOString()).toBe(
      '2026-10-05T17:30:00.000Z',
    );
    expect(nextMidnightMmt(new Date('2026-10-05T17:30:00Z')).toISOString()).toBe(
      '2026-10-06T17:30:00.000Z',
    );
  });
});

describe('MidnightRoomRefresher', () => {
  const users = [
    { user_id: 'ko-aung', employee_id: 'e4', sockets: 1 },
    { user_id: 'ko-htet', employee_id: 'e6', sockets: 1 },
    { user_id: 'kyawzin', employee_id: 'e1', sockets: 2 },
  ];

  it('Nothing changes before midnight Myanmar time; the run is at 00:00:00', async () => {
    vi.setSystemTime(mmt('2026-10-05T23:59:58'));
    publisher.connected = users;
    refresher.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(publisher.refreshedUsers).toStrictEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(publisher.refreshedUsers).toStrictEqual(['ko-aung', 'ko-htet', 'kyawzin']);
  });

  it('One failing user does not stop the others; one line with counts and no id', async () => {
    vi.setSystemTime(mmt('2026-10-05T23:59:59'));
    publisher.connected = users;
    publisher.failing.add('ko-htet');
    refresher.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(publisher.refreshedUsers).toHaveLength(3);
    expect(lines).toStrictEqual([
      { fields: { users: 3, sockets: 3, joined: 0, left: 2 }, message: 'rt.midnight_refresh' },
    ]);
  });

  it('It runs every day: a run at 00:00:07 is followed by the next at 00:00:00 the day after', async () => {
    vi.setSystemTime(mmt('2026-10-06T00:00:07'));
    publisher.connected = users;
    await refresher.run();
    expect(publisher.refreshedUsers).toHaveLength(3);
    const day = 24 * 60 * 60 * 1000;
    await vi.advanceTimersByTimeAsync(day - 7000 - 1);
    expect(publisher.refreshedUsers).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(publisher.refreshedUsers).toHaveLength(6);
  });

  it('No open socket: no grant is read and the next run is armed', async () => {
    vi.setSystemTime(mmt('2026-10-05T23:59:59'));
    refresher.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(publisher.refreshedUsers).toStrictEqual([]);
    expect(vi.getTimerCount()).toBe(1);
  });
});
