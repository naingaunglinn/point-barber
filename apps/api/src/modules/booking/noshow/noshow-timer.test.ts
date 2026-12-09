import { describe, expect, it, vi } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { Jobs } from '../../platform/index.js';
import { NoshowTimer } from './noshow-timer.js';

// add-booking-noshow task 3.1 (tests first, fake clock) — `NoshowTimer.schedule` (P3-RULE-08 · D-BKG-17 · design D3):
// BK-SU, Ma Su's Haircut with Ko Aung on Monday 05/Oct/2026 2:00 PM at B3, queues two jobs — the alarm with `startAfter`
// 2:00 PM and the auto-cancel with `startAfter` 2:40 PM — both with `{ booking_id, starts_at, snooze_seq: 0 }`
// and no `singletonKey`, in the caller's transaction.
const BK_SU = '0199a3f2-0000-7000-8000-0000000000b1';
const TX = { marker: 'tx' } as unknown as Tx;

function setup() {
  const send = vi.fn((..._args: unknown[]) => Promise.resolve('job-id'));
  const timer = new NoshowTimer({ send } as unknown as Jobs);
  return { timer, send };
}

describe('NoshowTimer.schedule — the pair of delayed jobs', () => {
  it('queues the alarm at 2:00 PM and the auto-cancel at 2:40 PM for BK-SU', async () => {
    const { timer, send } = setup();
    await timer.schedule(TX, {
      booking_id: BK_SU,
      starts_at: new Date('2026-10-05T14:00:00+06:30'),
    });
    expect(send).toHaveBeenCalledTimes(2);
    const data = { booking_id: BK_SU, starts_at: '2026-10-05T14:00:00+06:30', snooze_seq: 0 };
    expect(send.mock.calls[0]).toStrictEqual([
      TX,
      'booking.noshow_alarm',
      data,
      { startAfter: new Date('2026-10-05T14:00:00+06:30') },
    ]);
    expect(send.mock.calls[1]).toStrictEqual([
      TX,
      'booking.noshow_autocancel',
      data,
      { startAfter: new Date('2026-10-05T14:40:00+06:30') },
    ]);
  });

  it('sends no singletonKey, so a moved booking adds a pair and leaves the old one for the handlers to skip', async () => {
    const { timer, send } = setup();
    await timer.schedule(TX, {
      booking_id: BK_SU,
      starts_at: new Date('2026-10-05T16:00:00+06:30'),
    });
    for (const call of send.mock.calls) {
      expect(Object.keys(call[3] as object)).toStrictEqual(['startAfter']);
    }
  });

  it('adds the 40 minutes across midnight: a 11:30 PM start auto-cancels at 12:10 AM the next day', async () => {
    const { timer, send } = setup();
    await timer.schedule(TX, {
      booking_id: BK_SU,
      starts_at: new Date('2026-10-05T23:30:00+06:30'),
    });
    expect(send.mock.calls[1]?.[3]).toStrictEqual({
      startAfter: new Date('2026-10-06T00:10:00+06:30'),
    });
    expect(send.mock.calls[1]?.[2]).toMatchObject({ starts_at: '2026-10-05T23:30:00+06:30' });
  });

  it('lets a failing send reach the caller, so its transaction rolls back and no job stays', async () => {
    const { timer, send } = setup();
    send.mockRejectedValueOnce(new Error('queue gone'));
    await expect(
      timer.schedule(TX, { booking_id: BK_SU, starts_at: new Date('2026-10-05T14:00:00+06:30') }),
    ).rejects.toThrow('queue gone');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
