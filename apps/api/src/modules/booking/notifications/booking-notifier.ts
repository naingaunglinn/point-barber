import { Inject, Injectable } from '@nestjs/common';
import { toMmtIso } from '@point/shared';
import type { Logger } from 'pino';
import { z } from 'zod';

import { PrismaService } from '../../../common/database/prisma.service.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import type { DomainEvent } from '../../../common/events/domain-events.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { PeopleDirectory } from '../../people/index.js';
import { Notifications } from '../../platform/index.js';
import { BookingsRepository } from '../repositories/bookings.repository.js';

// `BookingNotifier` (add-staff-booking design D7 · task group 6 · P3-RULE-04 #9 · P3-RULE-12 · D-BKG-23 · AD-TODAY-04 ·
// P8-RULE-02 · ADR-008): the one place that maps booking events to notifications; `add-notifications-inbox` stays
// generic and knows no booking rule. A domain-event handler that runs after the commit, best effort: an error is logged
// and the booking stays committed. A replay, a refusal and a rollback raise no `booking.created`, so they notify nobody.
// It reads the customer's name from the booking row (`bookings.customer_name`), never from the event, which carries ids
// and status only (RT-11 = B). One mapping so far: `booking.created` → `booking.new` for the booked barber's user,
// minus the actor (the type's `exclude_actor` — a barber who booked himself gets none). #38 adds
// `booking.rescheduled` / `booking.cancelled` and #39 `booking.noshow_alarm` to this handler.

const CREATED = 'booking.created';
export const BOOKING_NEW = 'booking.new';

const created = z.object({
  booking_id: z.uuid(),
  branch_id: z.uuid(),
  booked_employee_id: z.uuid(),
  actor_user_id: z.uuid().nullable(),
});

@Injectable()
export class BookingNotifier {
  constructor(
    private readonly events: DomainEvents,
    private readonly bookings: BookingsRepository,
    private readonly directory: PeopleDirectory,
    private readonly notifications: Notifications,
    private readonly prisma: PrismaService,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** Subscribes the handlers; called once by `BookingModule` at start-up. */
  register(): void {
    this.events.on(CREATED, (event) => this.onCreated(event));
  }

  /** `booking.created` → `booking.new`. Never throws: the booking is committed whatever happens here. */
  async onCreated(event: DomainEvent): Promise<void> {
    try {
      const data = created.parse(event.payload);
      const booking = await this.bookings.notificationSource(data.booking_id);
      if (booking === null) return;
      const barberUserId = await this.directory.userIdOfEmployee(
        this.prisma,
        data.booked_employee_id,
      );
      if (barberUserId === null) return;
      await this.notifications.emit(BOOKING_NEW, {
        branch_id: data.branch_id,
        entity_type: 'bookings',
        entity_id: data.booking_id,
        payload: { customer_name: booking.customer_name, starts_at: toMmtIso(booking.starts_at) },
        recipients: [barberUserId],
        actor_user_id: data.actor_user_id,
        // The booking is the occurrence: a second delivery of the same event never makes a second row.
        occurrence: data.booking_id,
      });
    } catch (error) {
      this.log.error({ err: error, event: event.name }, 'booking.new notification failed');
    }
  }
}
