import { z } from 'zod';

import { AuditSource } from '../constants/status.js';
import { codeOf, userRefSchema, wireDateTime } from '../schemas/wire.js';

// P8.AUD.01 / 02 responses (OpenAPI Part 8 `AuditEventListItem` / `AuditEvent` — add-audit-log-screen design D1 · D6).
// Responses are strict objects (CG-API-03).

/** One row of the list. `link_path` is the record's screen when one exists (owner AL7 ★), else null. */
export const auditEventListItemSchema = z.strictObject({
  id: z.uuid(),
  occurred_at: wireDateTime,
  source: codeOf(AuditSource),
  action: z.string(),
  entity_type: z.string(),
  entity_id: z.uuid().nullable(),
  branch_id: z.uuid().nullable(),
  actor: userRefSchema.nullable(),
  device_label: z.string().nullable(),
  reason: z.string().nullable(),
  has_changes: z.boolean(),
  request_id: z.uuid().nullable(),
  link_path: z.string().nullable(),
});
export type AuditEventListItem = z.infer<typeof auditEventListItemSchema>;

/** One changed field: `label_key` = `field.<entity_type>.<field>` (design D6); a masked value reads `"•••"`. */
export const auditChangeSchema = z.strictObject({
  field: z.string(),
  label_key: z.string(),
  before: z.unknown(),
  after: z.unknown(),
});
export type AuditChange = z.infer<typeof auditChangeSchema>;

const image = z.record(z.string(), z.unknown()).nullable();

/** `GET /v1/audit-events/{id}`: the list item plus the changes, the redacted images and the visible related rows. */
export const auditEventSchema = auditEventListItemSchema.extend({
  changes: z.array(auditChangeSchema),
  before_data: image,
  after_data: image,
  related: z.array(auditEventListItemSchema),
});
export type AuditEvent = z.infer<typeof auditEventSchema>;

/** The list answer; `total` is always null — a hidden row is never counted (P8-RULE-06). */
export const auditEventListSchema = z.strictObject({
  items: z.array(auditEventListItemSchema),
  next_cursor: z.string().nullable(),
  total: z.null(),
});
export type AuditEventList = z.infer<typeof auditEventListSchema>;
