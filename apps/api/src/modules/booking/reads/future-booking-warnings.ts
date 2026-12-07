import { Inject, Injectable } from '@nestjs/common';
import type { WarningDto } from '@point/shared';
import { toMmtIso } from '@point/shared';
import type { Logger } from 'pino';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { WARNING_ITEMS_MAX } from '../../../common/limits.js';
import { LOGGER } from '../../../common/logging/logger.js';
import type { StatusWarningContext } from '../../people/index.js';
import { BookingsRepository } from '../repositories/bookings.repository.js';

// The `future_bookings` warning of P1.EMP.08 (add-employee-management design D7 · D-BKG-19): the barber's
// BOOKED bookings at the branch on a business date after the end date, by start then id. Bookings are
// only read, never changed. `people` holds the registry; `booking` registers this provider at start-up.
@Injectable()
export class FutureBookingWarnings {
  constructor(
    private readonly bookings: BookingsRepository,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async collect(tx: Tx, ctx: StatusWarningContext): Promise<WarningDto[]> {
    const rows = await this.bookings.bookedAfterAtBranch(tx, {
      employee_id: ctx.employee_id,
      branch_id: ctx.branch_id,
      after: ctx.after,
      take: WARNING_ITEMS_MAX,
    });
    if (rows.length === 0) return [];
    if (rows.length === WARNING_ITEMS_MAX) {
      this.log.warn({ employee_id: ctx.employee_id }, 'future_bookings warning cut at its limit');
    }
    return [
      {
        code: 'future_bookings',
        items: rows.map((row) => ({
          id: row.id,
          starts_at: toMmtIso(row.starts_at),
          customer_name: row.customer_name,
        })),
      },
    ];
  }
}
