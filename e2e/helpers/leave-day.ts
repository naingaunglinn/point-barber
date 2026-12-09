import { randomInt } from 'node:crypto';

import { utcDateOf } from './utc-date.js';

/** Days in one lane. Every (worker, spec file) pair draws from its own lane, so no two lanes overlap. */
export const LEAVE_DAY_SPAN = 350;
/** The spec files that book leaves: leave.spec.ts is lane 0, leave-inbox.spec.ts is lane 1. */
export const LEAVE_LANES = 2;

const issued = new Set<number>();

/**
 * A day 60 or more days ahead (UTC calendar; far enough from today that the 7-day look-back never
 * matters) for a leave in the e2e stack. The overlap check answers 409 when one person already has a
 * leave on the day, so a day is never handed out twice by this process, and each worker and spec file
 * keeps to its own band of `LEAVE_DAY_SPAN` days (700 days with one worker, as before); a viewport or project that repeats a test gets a new day.
 */
export function leaveDay(lane: number, workerIndex: number, today: Date = new Date()): string {
  if (!Number.isInteger(lane) || lane < 0 || lane >= LEAVE_LANES) {
    throw new Error(`leaveDay: lane ${String(lane)} is not one of 0..${String(LEAVE_LANES - 1)}`);
  }
  const first = 60 + (workerIndex * LEAVE_LANES + lane) * LEAVE_DAY_SPAN;
  for (let attempt = 0; attempt < 10 * LEAVE_DAY_SPAN; attempt += 1) {
    const offset = first + randomInt(LEAVE_DAY_SPAN);
    if (!issued.has(offset)) {
      issued.add(offset);
      const day = new Date(today);
      day.setUTCDate(day.getUTCDate() + offset);
      return utcDateOf(day);
    }
  }
  throw new Error(`leaveDay: lane ${String(lane)} of worker ${String(workerIndex)} is used up`);
}
