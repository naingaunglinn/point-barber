import { Controller, Get, Header } from '@nestjs/common';
import {
  type AvailabilityDatesQuery,
  type AvailabilityDates,
  type AvailabilityNext,
  type AvailabilityNextQuery,
  type AvailabilitySlotsQuery,
  type AvailabilitySlots as AvailabilitySlotsDto,
  ErrorCode,
  availabilityDatesQuerySchema,
  availabilityNextQuerySchema,
  availabilitySlotsQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Staff } from '../../../common/access/declarations.js';
import { inReadScope, toReadScope } from '../../../common/access/read-scope.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Availability } from './availability.js';
import { askedOf, itemsOf, toDatesDto, toNextDto, toSlotsDto } from './availability-dto.js';

// P2.AVL.01 – 03 (add-availability-lookup design D2 · D7 · P2-RULE-11 · API-PERM-03 · API-IDEM-06): the three
// staff lookups. Each is `@Staff()` — any signed-in staff member, no permission code — and the handler checks
// that `branch_id` is in the caller's read scope: a branch outside it answers 404 `not_found`, the same body
// as a branch id that names no branch. The function runs in one `REPEATABLE READ READ ONLY` snapshot (nothing
// is written, no lock is taken) and every answer carries `Cache-Control: no-store` (P2-RULE-10 step 6). The
// controller holds no rule: it parses, calls `Availability` and maps the answer to the DTO.
@Controller('v1/availability')
export class AvailabilityController {
  constructor(
    private readonly availability: Availability,
    private readonly transactions: TransactionRunner,
  ) {}

  /** P2.AVL.01 — the date strip. */
  @Get('dates')
  @Staff()
  @Header('Cache-Control', 'no-store')
  async dates(
    @ZQuery(availabilityDatesQuerySchema) query: AvailabilityDatesQuery,
  ): Promise<AvailabilityDates> {
    this.assertInScope(query.branch_id);
    const days = await this.transactions.snapshot((db) =>
      this.availability.dates(db, {
        branch_id: query.branch_id,
        location_type: query.location_type,
        items: itemsOf(query.item),
        employee_ids: askedOf(query.employee_id),
        exclude_booking_id: query.exclude_booking_id ?? null,
        ...(query.from === undefined ? {} : { from: query.from }),
        ...(query.to === undefined ? {} : { to: query.to }),
      }),
    );
    return toDatesDto(days);
  }

  /** P2.AVL.02 — the starts of one date. */
  @Get('slots')
  @Staff()
  @Header('Cache-Control', 'no-store')
  async slots(
    @ZQuery(availabilitySlotsQuerySchema) query: AvailabilitySlotsQuery,
  ): Promise<AvailabilitySlotsDto> {
    this.assertInScope(query.branch_id);
    const day = await this.transactions.snapshot((db) =>
      this.availability.slots(db, {
        branch_id: query.branch_id,
        location_type: query.location_type,
        items: itemsOf(query.item),
        employee_ids: askedOf(query.employee_id),
        exclude_booking_id: query.exclude_booking_id ?? null,
        date: query.date,
      }),
    );
    return toSlotsDto(day);
  }

  /** P2.AVL.03 — each barber's next free start. */
  @Get('next')
  @Staff()
  @Header('Cache-Control', 'no-store')
  async next(
    @ZQuery(availabilityNextQuerySchema) query: AvailabilityNextQuery,
  ): Promise<AvailabilityNext> {
    this.assertInScope(query.branch_id);
    const items = await this.transactions.snapshot((db) =>
      this.availability.next(db, {
        branch_id: query.branch_id,
        location_type: query.location_type,
        items: itemsOf(query.item),
        employee_ids: query.employee_id.length === 0 ? null : query.employee_id,
      }),
    );
    return toNextDto(items);
  }

  private assertInScope(branchId: string): void {
    if (!inReadScope(toReadScope(AccessContext.scope()), branchId)) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }
  }
}
