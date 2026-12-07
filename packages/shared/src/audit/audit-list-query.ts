import { z } from 'zod';

import { AuditSource } from '../constants/status.js';
import { REPORT_MAX_DAYS } from '../reports/constants.js';
import { datesInRange } from '../reports/period.js';
import { listQuerySchema } from '../schemas/list-query.js';
import { repeated, wireDate } from '../schemas/wire.js';
import { plusDays } from '../time/business-date.js';
import type { BusinessDate } from '../time/instant.js';

// P8.AUD.01 query (add-audit-log-screen design D4 · spec "The list is filtered …" · "Dates select occurred_at …" ·
// "Rows are newest first …"). A request schema, so a plain z.object: an unknown member is stripped (CG-API-03).

/** The audit range limit (API-LIM-03 · P8-RULE-06): 366 business dates, both ends included. */
export const AUDIT_MAX_DAYS = REPORT_MAX_DAYS;
/** A request without dates lists today − 6 … today. */
export const AUDIT_DEFAULT_DAYS = 7;

const SOURCES: readonly number[] = Object.values(AuditSource);

/** A repeatable `source` of the digits 1 – 3; a value outside is one `invalid_value` issue on `source` itself. */
const sources = z
  .preprocess((value): unknown[] => (Array.isArray(value) ? value : [value]), z.array(z.unknown()))
  .superRefine((values, ctx) => {
    for (const value of values) {
      if (typeof value !== 'string' || !SOURCES.some((code) => String(code) === value)) {
        ctx.addIssue({ code: 'invalid_value', values: [...SOURCES], input: value });
      }
    }
  })
  .transform((values) => values.map((value) => Number(value)));

/**
 * `from` after `to` is the issue `invalid_value` on `to` (400 `validation`); a `source` outside 1 – 3 is the same
 * issue on `source`. `branch_id` and `source` are repeatable (OpenAPI Part 8 `auditList`).
 */
export const auditListQuerySchema = listQuerySchema
  .extend({
    entity_type: z.string().min(1).max(60).optional(),
    entity_id: z.uuid().optional(),
    actor_user_id: z.uuid().optional(),
    branch_id: repeated(z.uuid()).optional(),
    source: sources.optional(),
    action: z.string().min(1).max(50).optional(),
    request_id: z.uuid().optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
  })
  .check((ctx) => {
    const { from, to } = ctx.value;
    if (from !== undefined && to !== undefined && from > to) {
      ctx.issues.push({ code: 'invalid_value', values: [to], input: to, path: ['to'] });
    }
  });
export type AuditListQuery = z.infer<typeof auditListQuerySchema>;

export type AuditRangeResult =
  | { readonly ok: true; readonly from: BusinessDate; readonly to: BusinessDate }
  | { readonly ok: false; readonly code: 'validation' }
  | { readonly ok: false; readonly code: 'range_too_long'; readonly maxDays: number };

/**
 * The dates of a request by the injected clock's `today` (MMT): a missing `to` is today, a missing `from` is today − 6 (the
 * default week, so a lone `to` before that is `from` after `to`); `from` after `to` → `validation` on `to` (the order is checked first); more than
 * 366 dates → `range_too_long { max_days: 366 }`. There is no future-date check (reading 8).
 */
export function resolveAuditRange(
  query: { readonly from?: BusinessDate | undefined; readonly to?: BusinessDate | undefined },
  today: BusinessDate,
): AuditRangeResult {
  const from = query.from ?? plusDays(today, 1 - AUDIT_DEFAULT_DAYS);
  const to = query.to ?? today;
  if (from > to) return { ok: false, code: 'validation' };
  if (datesInRange(from, to) > AUDIT_MAX_DAYS) {
    return { ok: false, code: 'range_too_long', maxDays: AUDIT_MAX_DAYS };
  }
  return { ok: true, from, to };
}
