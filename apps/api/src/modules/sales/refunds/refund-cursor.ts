import { ErrorCode } from '@point/shared';
import { z } from 'zod';

import { ProblemException } from '../../../common/http/problem.exception.js';
import type { RefundPosition } from '../repositories/refunds.repository.js';

// The opaque cursor of `GET /v1/refunds` (API-DATA-08): the last item of the page — its `refunded_at`
// and `id`, the two keys of the order — as base64url. A cursor that does not decode is 400 `validation`
// on `cursor`.

const cursorSchema = z.strictObject({ at: z.iso.datetime(), id: z.uuid() });

export function encodeRefundCursor(item: RefundPosition): string {
  const cursor = { at: item.refunded_at.toISOString(), id: item.id };
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeRefundCursor(cursor: string): RefundPosition {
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
  if (!result.success) throw invalid;
  return { refunded_at: new Date(result.data.at), id: result.data.id };
}
