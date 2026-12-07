import { describe, expect, it } from 'vitest';

import { lastResendBoundary, nextResendBoundary } from './resend-day.js';

// add-employee-management task 3.8 — ADR-007: Resend's day starts at 06:30 Myanmar time (00:00 UTC).
const at = (time: string) => new Date(`2026-10-05T${time}+06:30`);

describe('lastResendBoundary / nextResendBoundary', () => {
  it('06:29 belongs to the day that began at 06:30 the day before', () => {
    const before = new Date('2026-10-06T06:29:00+06:30');
    expect(lastResendBoundary(before)).toStrictEqual(at('06:30:00'));
    expect(nextResendBoundary(before)).toStrictEqual(new Date('2026-10-06T06:30:00+06:30'));
  });

  it('06:30 starts the new day', () => {
    const start = new Date('2026-10-06T06:30:00+06:30');
    expect(lastResendBoundary(start)).toStrictEqual(start);
    expect(nextResendBoundary(start)).toStrictEqual(new Date('2026-10-07T06:30:00+06:30'));
  });

  it('9:30 AM is held until 06:30 the next morning', () => {
    expect(lastResendBoundary(at('09:30:00'))).toStrictEqual(at('06:30:00'));
    expect(nextResendBoundary(at('09:30:00'))).toStrictEqual(new Date('2026-10-06T06:30:00+06:30'));
  });
});
