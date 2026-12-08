import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  BookingStatus,
  type LocationType,
  type ReschedulePreviewDto,
  type RescheduleRequest,
  moneyToWire,
  toDate,
  toMmtIso,
} from '@point/shared';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { BookingChangesRepository } from '../repositories/booking-changes.repository.js';
import { type ReschedulePlan, ReschedulePlanner } from './reschedule-planner.js';

// P3.BKG.07 — the reschedule dry run (add-booking-reschedule-cancel design D7 · API-IDEM-06 · proposal reading 2): a
// `REPEATABLE READ READ ONLY` snapshot with no row lock and no write. A booking that is not BOOKED is 409
// `invalid_transition`, a stale `expected_updated_at` 409 `conflict`; what makes the new time impossible comes back
// as `available` = false with its code.

/** The plan as the OpenAPI `ReschedulePreview` (also the `context.preview` of 409 `price_changed`). */
export function toPreviewDto(plan: ReschedulePlan): ReschedulePreviewDto {
  const { booking, times } = plan;
  return {
    booking_id: booking.id,
    available: plan.problem === null,
    unavailable_reason: plan.problem?.code ?? null,
    current: {
      starts_at: toMmtIso(booking.starts_at),
      ends_at: toMmtIso(booking.ends_at),
      booked_employee_id: booking.booked_employee_id,
      location_type: booking.location_type as LocationType,
      total_amount: moneyToWire(plan.old_total),
    },
    proposed: {
      starts_at: toMmtIso(times.starts_at),
      ends_at: toMmtIso(times.ends_at),
      block_starts_at: toMmtIso(times.block_starts_at),
      block_ends_at: toMmtIso(times.block_ends_at),
      booked_employee_id: plan.employee_id,
      location_type: plan.location_type as LocationType,
      transport_fee_amount: plan.transport_fee === null ? null : moneyToWire(plan.transport_fee),
      items: plan.items.map((item) => ({
        booking_item_id: item.booking_item_id,
        service_id: item.service_id,
        service_variant_id: item.service_variant_id,
        unit_price_amount: moneyToWire(item.unit_price),
        duration_minutes: item.duration_minutes,
        buffer_minutes: item.buffer_minutes,
        repriced: item.repriced,
        reason: plan.mode === 'all' ? 'barber_or_location_changed' : item.kind,
      })),
      removed_item_ids: [...plan.removed_item_ids],
      total_amount: moneyToWire(plan.new_total),
    },
    price_change: {
      old_total_amount: moneyToWire(plan.old_total),
      new_total_amount: moneyToWire(plan.new_total),
      reason: plan.price_reason,
    },
  };
}

@Injectable()
export class ReschedulePreview {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly changes: BookingChangesRepository,
    private readonly planner: ReschedulePlanner,
  ) {}

  preview(id: string, body: RescheduleRequest): Promise<ReschedulePreviewDto> {
    return this.runner.snapshot(async (db) => {
      const booking = await this.changes.load(db, id);
      if (booking === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (booking.status !== BookingStatus.BOOKED) {
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
          context: { status: booking.status },
        });
      }
      if (toDate(body.expected_updated_at).getTime() !== booking.updated_at.getTime()) {
        throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      return toPreviewDto(await this.planner.plan(db, booking, body));
    });
  }
}
