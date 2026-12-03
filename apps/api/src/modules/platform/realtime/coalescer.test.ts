import type { RealtimeEnvelope } from '@point/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Clock } from '../../../common/clock/clock.js';
import { BranchCoalescer } from './coalescer.js';
import type { RealtimeMessage } from './publisher.js';

// add-realtime-gateway task 4.1 — `visit.*` and `sale.*` for one branch leave at most once per second
// (ADR-008 · RT-1 ★ · design D5), with the clock and the timer faked. Scenarios of the requirement of that name.
class NowClock extends Clock {
  override now(): Date {
    return new Date(Date.now());
  }
}
const message = (event: string, ...rooms: RealtimeMessage['rooms'][number][]): RealtimeMessage => ({
  rooms,
  envelope: {
    event,
    at: '2026-10-05T10:05:00+06:30',
    branch_id: null,
    entity_type: null,
    entity_id: null,
    actor_user_id: null,
    data: {},
  } satisfies RealtimeEnvelope,
});
const START = new Date('2026-10-05T10:05:00+06:30');

let sent: { at: number; message: RealtimeMessage }[];
let coalescer: BranchCoalescer;
const offsetMs = () => Date.now() - START.getTime();
const names = () => sent.map((s) => `${s.message.envelope.event}@${String(s.at)}`);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  sent = [];
  coalescer = new BranchCoalescer(new NowClock(), (m) => sent.push({ at: offsetMs(), message: m }));
});
afterEach(() => {
  coalescer.close();
  vi.useRealTimers();
});

/** What the bridge does with an offer: send when told to. */
const offer = (branch: string, m: RealtimeMessage): 'send' | 'held' => {
  const result = coalescer.offer(branch, m);
  if (result === 'send') sent.push({ at: offsetMs(), message: m });
  return result;
};

describe('BranchCoalescer', () => {
  it('Three events in 600 ms: the first at once, the last of the others at 1,000 ms', async () => {
    expect(offer('B3', message('visit.started', 'branch:b3'))).toBe('send');
    await vi.advanceTimersByTimeAsync(300);
    expect(offer('B3', message('sale.updated', 'branch:b3'))).toBe('held');
    await vi.advanceTimersByTimeAsync(300);
    const newest = message('sale.updated', 'branch:b3', 'user:u1');
    expect(offer('B3', newest)).toBe('held');
    await vi.advanceTimersByTimeAsync(400);
    expect(names()).toStrictEqual(['visit.started@0', 'sale.updated@1000']);
    expect(sent[1]?.message).toBe(newest);
  });

  it('Exactly 1,000 ms later it is sent at once', async () => {
    offer('B3', message('visit.started', 'branch:b3'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(offer('B3', message('sale.updated', 'branch:b3'))).toBe('send');
  });

  it('Just inside the second: held, sent at 1,000 ms after the emit', async () => {
    offer('B3', message('visit.started', 'branch:b3'));
    await vi.advanceTimersByTimeAsync(999);
    expect(offer('B3', message('sale.updated', 'branch:b3'))).toBe('held');
    await vi.advanceTimersByTimeAsync(1);
    expect(names()).toStrictEqual(['visit.started@0', 'sale.updated@1000']);
  });

  it('Another branch is independent', async () => {
    offer('B3', message('visit.started', 'branch:b3'));
    await vi.advanceTimersByTimeAsync(300);
    expect(offer('B3', message('sale.updated', 'branch:b3'))).toBe('held');
    expect(offer('B1', message('visit.started', 'branch:b1'))).toBe('send');
  });

  it('A held message keeps its own rooms', async () => {
    offer('B3', message('visit.started', 'branch:b3'));
    offer('B3', message('sale.updated', 'branch:b3', 'user:ko-aung'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent[1]?.message.rooms).toStrictEqual(['branch:b3', 'user:ko-aung']);
  });

  it('close() drops the timers', async () => {
    offer('B3', message('visit.started', 'branch:b3'));
    offer('B3', message('sale.updated', 'branch:b3'));
    coalescer.close();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
