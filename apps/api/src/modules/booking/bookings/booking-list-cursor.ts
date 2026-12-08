import { ErrorCode, toMmtIso } from '@point/shared';
import { z } from 'zod';

import { ProblemException } from '../../../common/http/problem.exception.js';

// The keyset cursor of P3.BKG.01 (add-booking-list design D5 · API-DATA-08): base64url of the JSON
// `{ "s": sort, "t": starts_at of the last row (ISO 8601 with its offset), "i": its id }`. It is parsed with
// Zod before any SQL, so a cursor that does not decode, lacks a member, holds a member of the wrong kind or was
// made for the other sort is 400 `validation` on `cursor`, never a cast error and a 500.

export type BookingListSort = 'starts_at' | '-starts_at';

const cursorSchema = z.strictObject({
  s: z.enum(['starts_at', '-starts_at']),
  t: z.iso.datetime({ offset: true }),
  i: z.uuid(),
});

/** The position after which the next page starts. */
export interface BookingListPosition {
  readonly starts_at: Date;
  readonly id: string;
}

export function encodeBookingListCursor(
  sort: BookingListSort,
  last: { readonly starts_at: Date; readonly id: string },
): string {
  const cursor: z.infer<typeof cursorSchema> = { s: sort, t: toMmtIso(last.starts_at), i: last.id };
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeBookingListCursor(
  cursor: string,
  sort: BookingListSort,
): BookingListPosition {
  const invalid = new ProblemException(ErrorCode.VALIDATION, 400, {
    errors: [{ field: 'cursor', code: 'invalid_type' }],
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid;
  }
  const result = cursorSchema.safeParse(parsed);
  if (!result.success || result.data.s !== sort) throw invalid;
  return { starts_at: new Date(result.data.t), id: result.data.i };
}
