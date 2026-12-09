import { Injectable } from '@nestjs/common';
import { toMmtIso } from '@point/shared';

import { DomainEvents } from '../../../common/events/domain-events.js';

// `SlotRelease.collect` (add-booking-reschedule-cancel design D9 · P3-RULE-13 · D-BKG-20): the one way a reschedule or a
// cancel gives a barber's block back. The internal event `booking.slot_released` is delivered after commit and dropped
// on a rollback; it has no `rooms` (nothing is sent to sockets) and no consumer in V1.

export const BOOKING_SLOT_RELEASED = 'booking.slot_released';

@Injectable()
export class SlotRelease {
  constructor(private readonly events: DomainEvents) {}

  collect(release: {
    readonly branch_id: string;
    readonly employee_id: string;
    readonly block: { readonly starts_at: Date; readonly ends_at: Date };
  }): void {
    this.events.collect({
      name: BOOKING_SLOT_RELEASED,
      payload: {
        branch_id: release.branch_id,
        employee_id: release.employee_id,
        block: {
          starts_at: toMmtIso(release.block.starts_at),
          ends_at: toMmtIso(release.block.ends_at),
        },
      },
    });
  }
}
