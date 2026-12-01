import { Prisma } from '../../../generated/prisma/client.js';

// The standing post request (add-purchases design D6 · P6-RULE-08 · review R2-12): "send to admin" has no column — it
// is the latest `purchase.request_post` audit row, standing while no edit has set `updated_at` past it. One
// definition of the condition, served by the index `audit_events (entity_type, entity_id, occurred_at)` (DB Part 8
// v1.2); the purchases list (`post_requested=true`) and the dashboards (#65 `purchase_posts`) both use it.

const ALIAS = /^[a-z_][a-z0-9_]*$/;

export const PostRequests = {
  /** The SQL condition on a `purchases` row aliased `alias`: a DRAFT whose post request stands. */
  standingFilter(alias: string): Prisma.Sql {
    if (!ALIAS.test(alias)) throw new Error(`PostRequests.standingFilter: bad alias ${alias}`);
    const p = Prisma.raw(alias);
    return Prisma.sql`(${p}.status = 1 AND EXISTS (
      SELECT 1 FROM audit_events a
       WHERE a.entity_type = 'purchases' AND a.entity_id = ${p}.id
         AND a.action = 'purchase.request_post' AND a.occurred_at >= ${p}.updated_at))`;
  },
} as const;
