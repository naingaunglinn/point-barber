import { describe, expect, it, vi } from 'vitest';

import { BookingCancelActor } from '@point/shared';

import type { Clock } from '../../../common/clock/clock.js';
import type { Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import type { DomainEvents } from '../../../common/events/domain-events.js';
import type { PeopleDirectory } from '../../people/index.js';
import type { Audit } from '../../platform/index.js';
import type { BookingView } from '../bookings/booking-view.js';
import type { Bookings } from '../bookings/bookings.js';
import type { CancelReasons } from '../cancel-reasons/cancel-reasons.js';
import type { BookingChangesRepository } from '../repositories/booking-changes.repository.js';
import { BookingCancel } from './booking-cancel.js';
import type { SlotRelease } from './slot-release.js';

// add-booking-reschedule-cancel task 3.3 — the optional `audit` argument of `BookingCancel.cancel` (design D8): a job
// (the no-show cancel of #39) writes its own action through `Audit.emitSystem`; the default is `booking.cancel` through
// `Audit.emit`. The reason and the event are the same either way.
const NOW = new Date('2026-10-05T10:00:00+06:30');
const booking = {
  id: '0199a3f2-0000-7000-8000-0000000000b1',
  branch_id: '0199a3f2-0000-7000-8000-0000000000b3',
  booked_employee_id: '0199a3f2-0000-7000-8000-0000000000e4',
  starts_at: new Date('2026-10-05T14:00:00+06:30'),
  block_starts_at: new Date('2026-10-05T14:00:00+06:30'),
  block_ends_at: new Date('2026-10-05T14:30:00+06:30'),
};
const reason = {
  id: '0199a3f2-0000-7000-8000-0000000000c1',
  name_mm: 'Customer မလာ',
  name_en: 'Customer no-show',
  requires_note: false,
  system_code: 1,
};

function setup() {
  const audit = { emit: vi.fn(() => Promise.resolve()), emitSystem: vi.fn() };
  const events = { collect: vi.fn() };
  const release = { collect: vi.fn() };
  const changes = {
    load: () => Promise.resolve(booking),
    markCancelled: vi.fn(() => Promise.resolve()),
  };
  const cancel = new BookingCancel(
    {} as unknown as TransactionRunner,
    { now: () => NOW } as unknown as Clock,
    { lockBooked: () => Promise.resolve({}) } as unknown as Bookings,
    changes as unknown as BookingChangesRepository,
    { usable: () => Promise.resolve(reason) } as unknown as CancelReasons,
    { toDto: () => Promise.resolve({}) } as unknown as BookingView,
    audit as unknown as Audit,
    release as unknown as SlotRelease,
    events as unknown as DomainEvents,
    { userIdOfEmployee: () => Promise.resolve(null) } as unknown as PeopleDirectory,
  );
  return { cancel, audit, events, release, changes };
}

describe('BookingCancel.cancel — the audit argument', () => {
  it('writes booking.cancel through Audit.emit by default', async () => {
    const { cancel, audit } = setup();
    await cancel.cancel({} as Tx, booking.id, {
      reason_id: reason.id,
      actor: BookingCancelActor.STAFF,
      user_id: null,
    });
    expect(audit.emitSystem).not.toHaveBeenCalled();
    expect(audit.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'booking.cancel',
        reason: 'Customer မလာ',
        after: {
          cancel_reason_id: reason.id,
          system_code: 1,
          note: null,
          cancelled_by_actor: BookingCancelActor.STAFF,
        },
      }),
    );
  });

  it('writes the job’s own action through Audit.emitSystem when asked, and still releases and raises the event', async () => {
    const { cancel, audit, events, release, changes } = setup();
    await cancel.cancel({} as Tx, booking.id, {
      reason_id: reason.id,
      actor: BookingCancelActor.SYSTEM,
      user_id: null,
      audit: { action: 'booking.auto_cancel', source: 'system' },
    });
    expect(audit.emit).not.toHaveBeenCalled();
    expect(audit.emitSystem).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'booking.auto_cancel', branch_id: booking.branch_id }),
    );
    expect(release.collect).toHaveBeenCalledTimes(1);
    expect(events.collect).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'booking.cancelled',
        payload: expect.objectContaining({
          cancelled_by_actor: BookingCancelActor.SYSTEM,
          reason_system_code: 1,
        }),
      }),
    );
    expect(changes.markCancelled).toHaveBeenCalledWith(
      expect.anything(),
      booking.id,
      expect.objectContaining({ actor: BookingCancelActor.SYSTEM, user_id: null }),
      NOW,
    );
  });
});
