import { Injectable } from '@nestjs/common';
import {
  type AvailabilityDates,
  type AvailabilitySlots as AvailabilitySlotsDto,
  ErrorCode,
  LocationType,
  type RescheduleDatesQuery,
  type RescheduleSlotsQuery,
} from '@point/shared';

import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import {
  Availability,
  type AvailabilityItem,
  type AvailabilityQuery,
  type FixedAvailabilityItem,
  toDatesDto,
  toSlotsDto,
} from '../../scheduling/index.js';
import {
  BookingChangesRepository,
  type ChangeBooking,
} from '../repositories/booking-changes.repository.js';

// P3.BKG.11 / 12 — the date strip and the slots of a reschedule (add-booking-reschedule-cancel design D2 · D3 · D5 ·
// P3-RULE-06 · RC-1 ★): the Part 2 availability of the booking's branch with this booking excluded. `keep` = an item of
// this booking at its snapshot length (a foreign id is 404), `item` = a service timed by the quote; neither sent = every
// item kept. A different barber or location prices and times every item by the quote. One `REPEATABLE READ READ ONLY`
// snapshot, nothing locked or written.

export type Members = Pick<RescheduleDatesQuery, 'keep' | 'item' | 'employee_id' | 'location_type'>;

@Injectable()
export class RescheduleReads {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly changes: BookingChangesRepository,
    private readonly availability: Availability,
  ) {}

  dates(id: string, query: RescheduleDatesQuery): Promise<AvailabilityDates> {
    return this.runner.snapshot(async (db) => {
      const { input } = await this.prepare(db, id, query);
      const days = await this.availability.dates(db, {
        ...input,
        ...(query.from === undefined ? {} : { from: query.from }),
        ...(query.to === undefined ? {} : { to: query.to }),
      });
      return toDatesDto(days);
    });
  }

  slots(id: string, query: RescheduleSlotsQuery): Promise<AvailabilitySlotsDto> {
    return this.runner.snapshot(async (db) => {
      const { input } = await this.prepare(db, id, query);
      return toSlotsDto(await this.availability.slots(db, { ...input, date: query.date }));
    });
  }

  private async prepare(
    db: Tx,
    id: string,
    query: Members,
  ): Promise<{ booking: ChangeBooking; input: AvailabilityQuery }> {
    const booking = await this.changes.load(db, id);
    if (booking === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return { booking, input: this.inputFor(booking, query) };
  }

  /**
   * The availability call of a loaded booking (design D2 · D3 · D5), without a read: the public manage reads
   * (add-public-booking-manage design D3) check the state and the cutoff between the load and this call.
   */
  inputFor(booking: ChangeBooking, query: Members): AvailabilityQuery {
    const employeeId = query.employee_id ?? booking.booked_employee_id;
    const location = query.location_type ?? booking.location_type;
    const reprice = employeeId !== booking.booked_employee_id || location !== booking.location_type;

    const byId = new Map(booking.items.map((item) => [item.id, item]));
    const kept = query.keep.length === 0 && query.item.length === 0 ? [...byId.keys()] : query.keep;
    const fromBooking = kept.map((itemId): AvailabilityItem | FixedAvailabilityItem => {
      const item = byId.get(itemId);
      if (item === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      const base = { service_id: item.service_id, service_variant_id: item.service_variant_id };
      return reprice
        ? base
        : {
            ...base,
            fixed: { duration_minutes: item.duration_minutes, buffer_minutes: item.buffer_minutes },
          };
    });
    const quoted = query.item.map((value): AvailabilityItem => {
      const [service_id = '', variant] = value.split(':');
      return variant === undefined ? { service_id } : { service_id, service_variant_id: variant };
    });

    // D5: a booking that stays HOME keeps its own travel; a move to HOME reads the branch setting (null = the default).
    const travel =
      location !== LocationType.HOME
        ? 0
        : booking.location_type === LocationType.HOME
          ? Math.round((booking.starts_at.getTime() - booking.block_starts_at.getTime()) / 60_000)
          : null;
    return {
      branch_id: booking.branch_id,
      location_type: location as LocationType,
      items: [...fromBooking, ...quoted],
      employee_ids: [employeeId],
      exclude_booking_id: booking.id,
      travel_minutes: travel,
    };
  }
}
