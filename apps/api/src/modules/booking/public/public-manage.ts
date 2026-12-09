import { Injectable } from '@nestjs/common';
import {
  type PublicAvailabilityDatesDto,
  type PublicAvailabilitySlotsDto,
  type PublicManageDatesQuery,
  type PublicManageSlotsQuery,
  ErrorCode,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Availability } from '../../scheduling/index.js';
import { RescheduleReads } from '../changes/reschedule-reads.js';
import {
  type ChangeBooking,
  BookingChangesRepository,
} from '../repositories/booking-changes.repository.js';
import { ManageCutoff } from './manage-cutoff.js';
import { ManageLink } from './manage-link.js';
import { toPublicDatesDto, toPublicSlotsDto } from './public-availability-dto.js';
import { PublicLookups } from './public-lookups.js';

// `PublicManage` (add-public-booking-manage design D1 · D3 · P3.PUB.08 – 12 · P3-RULE-06 / 09 / 10 · owner MG-A): what the
// manage link does with its booking. The lookups here (P3.PUB.08 / 09) are reads on one `REPEATABLE READ READ ONLY`
// snapshot the caller opens; the order of the checks is the spec's: the token (404, one body for a malformed and an unknown
// one), the state (409 `invalid_transition` — before the cutoff), the cutoff (422 `change_cutoff_passed` — MG-A: the reads
// refuse too), the items cap (422 `too_many_services`), then #38's availability call with this booking excluded, its kept
// items at their snapshot durations and its own travel. The answers hold no block or buffer member.

@Injectable()
export class PublicManage {
  constructor(
    private readonly link: ManageLink,
    private readonly changes: BookingChangesRepository,
    private readonly cutoff: ManageCutoff,
    private readonly reads: RescheduleReads,
    private readonly availability: Availability,
    private readonly lookups: PublicLookups,
    private readonly clock: Clock,
  ) {}

  /** P3.PUB.08 — the date strip of the booking behind `token`. */
  async dates(
    db: Tx,
    token: string,
    query: PublicManageDatesQuery,
  ): Promise<PublicAvailabilityDatesDto> {
    const booking = await this.open(db, token, query);
    const days = await this.availability.dates(db, {
      ...this.reads.inputFor(booking, query),
      ...(query.from === undefined ? {} : { from: query.from }),
      ...(query.to === undefined ? {} : { to: query.to }),
    });
    return toPublicDatesDto(days);
  }

  /** P3.PUB.09 — the slots of one date of the booking behind `token`. */
  async slots(
    db: Tx,
    token: string,
    query: PublicManageSlotsQuery,
  ): Promise<PublicAvailabilitySlotsDto> {
    const booking = await this.open(db, token, query);
    const day = await this.availability.slots(db, {
      ...this.reads.inputFor(booking, query),
      date: query.date,
    });
    return toPublicSlotsDto(day);
  }

  /** The booking behind the token, once it is BOOKED, before its cutoff and within the items cap (design D3 — reads). */
  private async open(
    db: Tx,
    token: string,
    query: { readonly keep: readonly string[]; readonly item: readonly string[] },
  ): Promise<ChangeBooking> {
    const id = await this.link.resolve(db, token);
    const booking = await this.changes.load(db, id);
    if (booking === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    this.cutoff.assertOpen(booking, this.clock.now(), await this.cutoff.minutes());
    await this.lookups.assertWithinCap(booking.branch_id, query.keep.length + query.item.length);
    return booking;
  }
}
