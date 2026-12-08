import { z } from 'zod';

import { NotificationCategory } from '../shapes.js';
import { listQuerySchema } from './list-query.js';
import { wireDateTime } from './wire.js';

// add-notifications-inbox design D8 · P8.NTF.01 / 02 · OpenAPI Part 8 `Notification`: the schemas of the
// bell's reads and the body of read-all. Request objects are plain z.object (CG-API-03); responses are strict.
// The notification-type schemas (P8.NTT) are at the end.

const CATEGORIES = Object.values(NotificationCategory);

/** A repeatable `category` whose values are digits 1 – 6; a value outside is the issue `invalid_value`. */
const categories = z
  .preprocess((value): unknown[] => (Array.isArray(value) ? value : [value]), z.array(z.unknown()))
  .superRefine((values, ctx) => {
    for (const value of values) {
      if (typeof value !== 'string' || !CATEGORIES.some((code) => String(code) === value)) {
        ctx.addIssue({ code: 'invalid_value', values: CATEGORIES, input: value });
      }
    }
  })
  .transform((values) => values.map((value) => Number(value)));

/** P8.NTF.01 query: `limit` 1 – 100 (default 25), `cursor`, `unread=true`, repeatable `category`. */
export const notificationListQuerySchema = listQuerySchema.extend({
  unread: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
  category: categories.optional(),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

/** One row of the list: the eleven members, no text (D-PLT-03 · "A row stores a template key"). */
export const notificationSchema = z.strictObject({
  id: z.uuid(),
  type_code: z.string(),
  category: z.literal(CATEGORIES),
  template_key: z.string(),
  payload: z.record(z.string(), z.unknown()),
  link_path: z.string().nullable(),
  entity_type: z.string().nullable(),
  entity_id: z.uuid().nullable(),
  branch_id: z.uuid().nullable(),
  created_at: wireDateTime,
  read_at: wireDateTime.nullable(),
});
export type Notification = z.infer<typeof notificationSchema>;

/** `total` is always null (a count under the filters is not cheap — P8.NTF.01); `unread_count` is exact. */
export const notificationListSchema = z.strictObject({
  items: z.array(notificationSchema),
  next_cursor: z.string().nullable(),
  total: z.null(),
  unread_count: z.int().min(0),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

/** P8.NTF.02 — never capped by the server. */
export const unreadCountSchema = z.strictObject({ count: z.int().min(0) });
export type UnreadCount = z.infer<typeof unreadCountSchema>;

/** P8.NTF.04 body: `up_to` (ISO 8601 with offset, default now). No body is `{}`. */
export const readAllBodySchema = z.object({ up_to: wireDateTime.optional() }).default({});
export type ReadAllBody = z.infer<typeof readAllBodySchema>;

/** P8.NTF.04 answer: the rows changed and the caller's exact unread count afterwards. */
export const readAllResultSchema = z.strictObject({
  updated_count: z.int().min(0),
  unread_count: z.int().min(0),
});
export type ReadAllResult = z.infer<typeof readAllResultSchema>;

/** P8.NTT.01 query: the same repeatable `category` as the bell's list (no paging: there are few types). */
export const notificationTypeListQuerySchema = z.object({ category: categories.optional() });
export type NotificationTypeListQuery = z.infer<typeof notificationTypeListQuerySchema>;

/** `default_recipient_rule`: 1 ADMINS · 2 BRANCH_MANAGERS · 3 TARGET_USER · 4 BRANCH_STAFF (P8-RULE-02). */
const RECIPIENT_RULES = [1, 2, 3, 4] as const;

/** P8.NTT.01: one type as the screen reads it; `related_code` and `emitted_by` come from the catalogue file. */
export const notificationTypeSchema = z.strictObject({
  code: z.string(),
  category: z.literal(CATEGORIES),
  is_mandatory: z.boolean(),
  enabled: z.boolean(),
  default_recipient_rule: z.literal(RECIPIENT_RULES),
  related_code: z.string().nullable(),
  emitted_by: z.string(),
  updated_at: wireDateTime,
});
export type NotificationType = z.infer<typeof notificationTypeSchema>;

export const notificationTypeListSchema = z.strictObject({
  items: z.array(notificationTypeSchema),
});
export type NotificationTypeList = z.infer<typeof notificationTypeListSchema>;

/** P8.NTT.02 body (a request object: unknown members are dropped — CG-API-03). */
export const notificationTypeUpdateSchema = z.object({
  enabled: z.boolean(),
  expected_updated_at: wireDateTime.optional(),
});
export type NotificationTypeUpdate = z.infer<typeof notificationTypeUpdateSchema>;
