import { describe, expect, it } from 'vitest';

import { JOB_CATALOGUE } from './jobs.js';
import {
  JOB,
  NOSHOW_AUTOCANCEL_MINUTES,
  NOSHOW_SNOOZE_LIMIT,
  NOSHOW_SNOOZE_MINUTES,
} from './noshow.js';

// add-booking-noshow task 1.3 — the timer constants (D-BKG-17 · P3-RULE-08 · P3.BKG.10) and the two job names, which
// are rows of the ADR-002 catalogue.
describe('add-booking-noshow · timer constants', () => {
  it('holds the locked values: 10 minutes, 4 snoozes, auto-cancel 40 minutes after the start', () => {
    expect(NOSHOW_SNOOZE_MINUTES).toBe(10);
    expect(NOSHOW_SNOOZE_LIMIT).toBe(4);
    expect(NOSHOW_AUTOCANCEL_MINUTES).toBe(40);
  });

  it('names the two queues, both rows of JOB_CATALOGUE owned by Part 3 with a dead letter', () => {
    expect(Object.values(JOB)).toStrictEqual(['booking.noshow_alarm', 'booking.noshow_autocancel']);
    for (const name of Object.values(JOB)) {
      expect(JOB_CATALOGUE[name]).toStrictEqual({ owner_part: 3, cron: [], dead_letter: true });
    }
  });
});
