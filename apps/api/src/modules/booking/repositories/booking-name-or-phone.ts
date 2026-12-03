import type { CustomerQuery } from '@point/shared';

import { Prisma } from '../../../generated/prisma/client.js';

// The bookings name-or-phone predicate (owner BL1 · add-global-search design D3 — shared with
// `add-booking-list` #87, created by whichever merges first): the same two forms as the customer list.
// A phone search (≥ 6 digits) matches when the digits, as typed or with a leading 0 read as 95, appear
// anywhere in the customer's `phone_normalized`; any other text matches when the booking's `customer_name`
// or the customer's `name` contains it as plain text — `%`, `_` and `\` are already escaped in the pattern.
// `b` is `bookings`, `c` the booking's customer.
export function bookingNameOrPhone(query: CustomerQuery): Prisma.Sql {
  if (query.kind === 'phone') {
    return Prisma.sql`(${Prisma.join(
      query.digits.map((digits) => Prisma.sql`c.phone_normalized LIKE ${`%${digits}%`}`),
      ' OR ',
    )})`;
  }
  const pattern = `%${query.pattern}%`;
  return Prisma.sql`(b.customer_name ILIKE ${pattern} OR c.name ILIKE ${pattern})`;
}
