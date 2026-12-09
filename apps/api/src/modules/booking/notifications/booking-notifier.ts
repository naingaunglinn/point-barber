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
// minus the actor (the type's `exclude_actor` — a barber who booked himself gets none). add-booking-reschedule-cancel
// (design D11 · task 5.2) adds `booking.updated` carrying `previous_starts_at` (a reschedule) → `booking.rescheduled` to
// the old and the new booked barber's users, and `booking.cancelled` → `booking.cancelled` to the booked barber's user,
// both minus the actor; a details edit raises `booking.updated` without `previous_starts_at` and notifies nobody. #39
// adds `booking.noshow_alarm` to this handler.

const CREATED = 'booking.created';
const UPDATED = 'booking.updated';
const CANCELLED = 'booking.cancelled';
export const BOOKING_NEW = 'booking.new';
export const BOOKING_RESCHEDULED = 'booking.rescheduled';
export const BOOKING_CANCELLED_NOTICE = 'booking.cancelled';

const created = z.object({
  booking_id: z.uuid(),
  branch_id: z.uuid(),
  booked_employee_id: z.uuid(),
  actor_user_id: z.uuid().nullable(),
});

const updated = z.object({
  booking_id: z.uuid(),
  branch_id: z.uuid(),
  booked_employee_id: z.uuid(),
  starts_at: z.string(),
  previous_employee_id: z.uuid().optional(),
  previous_starts_at: z.string().optional(),
  actor_user_id: z.uuid().nullable(),
});

const cancelled = z.object({
  booking_id: z.uuid(),
  branch_id: z.uuid(),
  starts_at: z.string(),
  cancelled_by_actor: z.number().int(),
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
    this.events.on(UPDATED, (event) => this.onUpdated(event));
    this.events.on(CANCELLED, (event) => this.onCancelled(event));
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
      });
    } catch (error) {
      this.log.error({ err: error, event: event.name }, 'booking.new notification failed');
    }
  }

  /**
   * `booking.updated` of a reschedule → `booking.rescheduled` to the old and the new booked barber (one row each, one
   * when he is the same), the actor left out by the type. An edit of the details has no `previous_starts_at`: no row.
   */
  async onUpdated(event: DomainEvent): Promise<void> {
    try {
      const data = updated.parse(event.payload);
      if (data.previous_starts_at === undefined) return;
      const booking = await this.bookings.notificationSource(data.booking_id);
      if (booking === null) return;
      const employeeIds = [
        data.previous_employee_id ?? data.booked_employee_id,
        data.booked_employee_id,
      ];
      const recipients = await this.usersOf(employeeIds);
      if (recipients.length === 0) return;
      await this.notifications.emit(BOOKING_RESCHEDULED, {
        branch_id: data.branch_id,
        entity_type: 'bookings',
        entity_id: data.booking_id,
        payload: {
          customer_name: booking.customer_name,
          starts_at: data.starts_at,
          previous_starts_at: data.previous_starts_at,
        },
        recipients,
        actor_user_id: data.actor_user_id,
      });
    } catch (error) {
      this.log.error({ err: error, event: event.name }, 'booking.rescheduled notification failed');
    }
  }

  /**
   * `booking.cancelled` → `booking.cancelled` to the booked barber (read from the booking row, never the event), the
   * actor left out: his own cancel notifies nobody, #39's auto-cancel (no actor) and a Manager's cancel notify him.
   */
  async onCancelled(event: DomainEvent): Promise<void> {
    try {
      const data = cancelled.parse(event.payload);
      const booking = await this.bookings.notificationSource(data.booking_id);
      if (booking === null) return;
      const recipients = await this.usersOf([booking.booked_employee_id]);
      if (recipients.length === 0) return;
      await this.notifications.emit(BOOKING_CANCELLED_NOTICE, {
        branch_id: data.branch_id,
        entity_type: 'bookings',
        entity_id: data.booking_id,
        payload: {
          customer_name: booking.customer_name,
          starts_at: data.starts_at,
          cancelled_by_actor: data.cancelled_by_actor,
        },
        recipients,
        actor_user_id: data.actor_user_id,
      });
    } catch (error) {
      this.log.error({ err: error, event: event.name }, 'booking.cancelled notification failed');
    }
  }

  /** The users of these employees, each once; an employee without a user is skipped. */
  private async usersOf(employeeIds: readonly string[]): Promise<string[]> {
    const users = new Set<string>();
    for (const employeeId of new Set(employeeIds)) {
      const userId = await this.directory.userIdOfEmployee(this.prisma, employeeId);
      if (userId !== null) users.add(userId);
    }
    return [...users];
  }
}
