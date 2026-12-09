import { Injectable } from '@nestjs/common';
import { JOB, NOSHOW_AUTOCANCEL_MINUTES, toMmtIso } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Jobs } from '../../platform/index.js';

// `NoshowTimer` (add-booking-noshow design D1 · D3 · task 3.1 · D-BKG-17 · P3-RULE-08 · ADR-002 action item 6): the pair of
// delayed jobs of one booking start time — the alarm at `starts_at`, the auto-cancel `NOSHOW_AUTOCANCEL_MINUTES` (40)
// later. No `singletonKey` and no `cancel()` of older jobs: a booking that moves, is cancelled or is started leaves its old
// jobs queued, and a stale job is a no-op in its handler (D4 / D5, part A2). Both jobs are sent inside the caller's
// transaction (`Jobs.send(tx, …)`), so a rollback leaves none. Nothing calls `schedule` yet — the create, the reschedule
// and the deploy step come with part A2, together with the handlers (NS-3 ★: a queue without its handlers lets jobs wait).

const MINUTE_MS = 60_000;

/** What the two jobs carry: the booking, the start they were queued for (an instant) and the snooze sequence (0). */
export interface NoshowJobData {
  readonly booking_id: string;
  readonly starts_at: string;
  readonly snooze_seq: number;
}

@Injectable()
export class NoshowTimer {
  constructor(private readonly jobs: Jobs) {}

  /** Queues the alarm at `starts_at` and the auto-cancel at `starts_at` + 40 minutes. */
  async schedule(tx: Tx, booking: { booking_id: string; starts_at: Date }): Promise<void> {
    const data: NoshowJobData = {
      booking_id: booking.booking_id,
      starts_at: toMmtIso(booking.starts_at),
      snooze_seq: 0,
    };
    await this.jobs.send(tx, JOB.BOOKING_NOSHOW_ALARM, data, { startAfter: booking.starts_at });
    await this.jobs.send(tx, JOB.BOOKING_NOSHOW_AUTOCANCEL, data, {
      startAfter: new Date(booking.starts_at.getTime() + NOSHOW_AUTOCANCEL_MINUTES * MINUTE_MS),
    });
  }
}
