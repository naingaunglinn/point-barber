import { Injectable } from '@nestjs/common';
import {
  type BookingSearchHit,
  BookingStatus,
  type CustomerQuery,
  codeOf,
  toMmtIso,
} from '@point/shared';
import { z } from 'zod';

import { type ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { BookingReach, BookingSearchPort } from '../../platform/index.js';
import { bookingNameOrPhone } from './booking-name-or-phone.js';

// The bookings group of global search (add-global-search D1 / D3 · owner GS2 / BL1 · Part 3 §6 · P3-RULE-11):
// bookings whose `business_date` is today or later, of every status, found by name or phone, earliest
// first. Reach comes only from the caller's grants: the branches of a booking code, or one barber's own
// bookings. A read — the booking module owns the table and writes nothing here.

const rowSchema = z.object({
  id: z.uuid(),
  starts_at: z.date(),
  branch_id: z.uuid(),
  customer_name: z.string(),
  booked_employee_id: z.uuid(),
  status: codeOf(BookingStatus),
});

function reachOf(reach: BookingReach): Prisma.Sql {
  if ('ownEmployeeId' in reach)
    return Prisma.sql`b.booked_employee_id = ${reach.ownEmployeeId}::uuid`;
  return inScope(reach.branches);
}

function inScope(scope: ReadScope): Prisma.Sql {
  return scope === 'all' ? Prisma.sql`TRUE` : Prisma.sql`b.branch_id = ANY(${[...scope]}::uuid[])`;
}

@Injectable()
export class BookingSearchRepository implements BookingSearchPort {
  async find(
    db: Tx,
    query: CustomerQuery,
    reach: BookingReach,
    today: string,
    limit: number,
  ): Promise<BookingSearchHit[]> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT b.id, b.starts_at, b.branch_id, b.customer_name, b.booked_employee_id, b.status
      FROM bookings b JOIN customers c ON c.id = b.customer_id
      WHERE b.business_date >= ${today}::date AND ${reachOf(reach)} AND ${bookingNameOrPhone(query)}
      ORDER BY b.starts_at, b.id
      LIMIT ${limit}`;
    return rows.map((row) => {
      const hit = rowSchema.parse(row);
      return { ...hit, starts_at: toMmtIso(hit.starts_at) };
    });
  }
}
