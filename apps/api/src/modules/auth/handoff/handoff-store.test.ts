import { describe, expect, it } from 'vitest';

import { Clock } from '../../../common/clock/clock.js';
import { HANDOFF_TTL_MS, HandoffStore, type ParkedSession } from './handoff-store.js';

// add-android-shell task 1.2 — pending at the start, parked at the callback, expiry 5 minutes after
// the start, single use, the minute sweep (P1.AUTH.06 · ADR-005 · design D6).
class FakeClock extends Clock {
  constructor(private ms: number) {
    super();
  }
  override now(): Date {
    return new Date(this.ms);
  }
  advance(ms: number): void {
    this.ms += ms;
  }
}

const START = Date.parse('2026-10-05T10:00:00+06:30');
const C1 = 'E9Mxz0Wc3rQkVb1AaH4nT6yUoPdSgLjIfZ2XeKh8N5w';
const C2 = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const session: ParkedSession = {
  userId: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70',
  sessionId: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e71',
  token: 'T'.repeat(43),
  deviceLabel: 'Chrome on Android',
};

function store() {
  const clock = new FakeClock(START);
  return { clock, store: new HandoffStore(clock) };
}

describe('HandoffStore (task 1.2)', () => {
  it('an unknown challenge is invalid', () => {
    expect(store().store.collect(C1)).toStrictEqual({ kind: 'invalid' });
  });

  it('a started challenge is pending, and polling leaves it pending', () => {
    const { store: s } = store();
    s.begin(C1);
    expect(s.isPending(C1)).toBe(true);
    expect(s.collect(C1)).toStrictEqual({ kind: 'pending' });
    expect(s.collect(C1)).toStrictEqual({ kind: 'pending' });
  });

  it('a parked session is handed over once, then the challenge is invalid', () => {
    const { store: s } = store();
    s.begin(C1);
    expect(s.park(C1, session)).toBe(true);
    expect(s.isPending(C1)).toBe(false);
    expect(s.collect(C1)).toStrictEqual({ kind: 'parked', session });
    expect(s.collect(C1)).toStrictEqual({ kind: 'invalid' });
  });

  it('cannot park under an unknown challenge or park twice', () => {
    const { store: s } = store();
    expect(s.park(C1, session)).toBe(false);
    s.begin(C1);
    expect(s.park(C1, session)).toBe(true);
    expect(s.park(C1, { ...session, token: 'U'.repeat(43) })).toBe(false);
    expect(s.collect(C1)).toStrictEqual({ kind: 'parked', session });
  });

  it('expires 5 minutes after the start: 10:04:59.999 holds, 10:05:00 does not', () => {
    const { clock, store: s } = store();
    s.begin(C1);
    clock.advance(HANDOFF_TTL_MS - 1);
    expect(s.collect(C1)).toStrictEqual({ kind: 'pending' });
    clock.advance(1);
    expect(s.collect(C1)).toStrictEqual({ kind: 'invalid' });
  });

  it('the callback does not extend the 5 minutes', () => {
    const { clock, store: s } = store();
    s.begin(C1);
    clock.advance(4 * 60 * 1000);
    expect(s.park(C1, session)).toBe(true);
    clock.advance(60 * 1000);
    expect(s.collect(C1)).toStrictEqual({ kind: 'invalid' });
  });

  it('a callback after the 5 minutes cannot park', () => {
    const { clock, store: s } = store();
    s.begin(C1);
    clock.advance(HANDOFF_TTL_MS);
    expect(s.isPending(C1)).toBe(false);
    expect(s.park(C1, session)).toBe(false);
  });

  it('a second start restarts a pending challenge but never replaces a parked session', () => {
    const { clock, store: s } = store();
    s.begin(C1);
    clock.advance(4 * 60 * 1000);
    s.begin(C1);
    clock.advance(4 * 60 * 1000);
    expect(s.collect(C1)).toStrictEqual({ kind: 'pending' });
    s.park(C1, session);
    s.begin(C1);
    expect(s.collect(C1)).toStrictEqual({ kind: 'parked', session });
  });

  it('the minute sweep drops abandoned entries without anyone asking for them', () => {
    const { clock, store: s } = store();
    s.begin(C1);
    s.begin(C2);
    expect(s.size).toBe(2);
    clock.advance(HANDOFF_TTL_MS + 1);
    s.begin('x'.repeat(43)); // the next call after a minute sweeps
    expect(s.size).toBe(1);
  });

  it('does not sweep more often than once a minute', () => {
    const { clock, store: s } = store();
    s.begin(C1); // sweeps at the start
    clock.advance(270_000);
    s.begin(C2); // sweeps at +270 s: C1 is still alive
    clock.advance(30_000); // C1 expired at +300 s
    s.isPending(C2); // 30 s since the last sweep: no sweep, C1 stays in the map
    expect(s.size).toBe(2);
    clock.advance(30_000);
    s.isPending(C2); // 60 s since the last sweep: C1 goes
    expect(s.size).toBe(1);
  });
});
