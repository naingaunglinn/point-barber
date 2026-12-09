import { Injectable } from '@nestjs/common';
import { businessDateOf, wireDateTime } from '@point/shared';
import { z } from 'zod';

import {
  type Caller,
  type LoadedTarget,
  OrSelfResolvers,
  TargetResolvers,
  routeKey,
} from '../../../common/access/resolvers.js';
import type { RequestParts } from '../../../common/access/paths.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { Assignments } from '../../people/index.js';
import { BookingsRepository } from '../repositories/bookings.repository.js';

// The access of the booking routes (add-staff-booking design D2 · P3-RULE-11 · D-BKG-13 · API-PERM-02):
//   · `booking.selfCreate` — the named orSelf resolver of `POST /v1/bookings`: the booked barber is the caller and
//     is ACTIVE and assigned to the booking's branch on its business date (owner #9);
//   · the target loader of the entity routes, `{ branch_ids, booked_employee_id }`, which `GET` and `PATCH
//     /v1/bookings/:id` read through `params.id→entity.branch_id` and `entity.booked_employee_id`. Later changes
//     add their route keys to BOOKING_ROUTE_KEYS (#38 reschedule, preview, cancel · #39 snooze).
// The guard runs before the pipes, so the body is raw: a member that is missing or malformed makes the resolver
// answer false — the guard answers 403 before Zod would answer 400.

export const BOOKING_ROUTE_KEYS = [
  routeKey('GET', '/v1/bookings/:id'),
  routeKey('PATCH', '/v1/bookings/:id'),
  // add-booking-reschedule-cancel design D2: the preview, the confirm and the two reschedule availability reads.
  routeKey('POST', '/v1/bookings/:id/reschedule/preview'),
  routeKey('POST', '/v1/bookings/:id/reschedule'),
  routeKey('POST', '/v1/bookings/:id/cancel'),
  routeKey('GET', '/v1/bookings/:id/availability/dates'),
  routeKey('GET', '/v1/bookings/:id/availability/slots'),
];

export const BOOKING_SELF_CREATE = 'booking.selfCreate';

/** The three members the resolver reads; ids stay strings until `isUuid` has looked at them. */
const selfCreateBody = z.object({
  booked_employee_id: z.string(),
  branch_id: z.string(),
  starts_at: wireDateTime,
});

@Injectable()
export class BookingAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsRepository,
    private readonly assignments: Assignments,
  ) {}

  register(targets: TargetResolvers, orSelf: OrSelfResolvers): void {
    targets.register(BOOKING_ROUTE_KEYS, (id) => this.target(id));
    orSelf.register(BOOKING_SELF_CREATE, (parts, caller) => this.selfCreate(parts, caller));
  }

  private async target(id: string): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const booking = await this.bookings.accessTarget(id);
    return booking === null
      ? null
      : { branch_ids: [booking.branch_id], booked_employee_id: booking.booked_employee_id };
  }

  /** True when the booked barber is the caller and is assigned to the branch on the booking's date. */
  private async selfCreate(parts: RequestParts, caller: Caller): Promise<boolean> {
    const body = selfCreateBody.safeParse(parts.body);
    if (!body.success) return false;
    const { booked_employee_id, branch_id, starts_at } = body.data;
    if (booked_employee_id !== caller.employeeId) return false;
    if (!isUuid(branch_id)) return false;
    return this.assignments.isActiveAndAssigned(this.prisma, {
      employee_id: booked_employee_id,
      branch_id,
      date: businessDateOf(starts_at),
    });
  }
}
