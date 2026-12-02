import { z } from 'zod';

import { LocationType } from '../constants/status.js';
import { listQuerySchema } from './list-query.js';
import { codeOf, repeated, wireDate, wireDateTime } from './wire.js';

// The price grid DTOs and request schemas of add-service-prices (task 2.1), one per schema of point-sdd
// docs/api/openapi/part2-catalogue-scheduling.yaml v1.6 (API-ERR-03) and docs/api/openapi/part1-foundation.yaml
// v1.11 (EmployeePick). Money is whole MMK as a JSON integer, never a float (D-PLT-04 · API-DATA-02).

/** `location_type` of a request: 1 BRANCH (Shop) or 2 HOME. */
const locationType = z.literal([LocationType.BRANCH, LocationType.HOME]);

/** A query `location_type` — digits as a string; absent = 1 BRANCH (P2.PRC.01 / 03). */
const queryLocation = z.coerce.number().pipe(locationType).default(LocationType.BRANCH);

/**
 * `PriceCell` — one price of a grid: the variant key and the barber key (both null for a simple service's branch
 * price), the whole-MMK amount (`null` = not sold at Shop / the shop price at Home), the optional duration and
 * the Home-read flag. A write cell may carry `inherited_from_branch` (a grid read is sent back as it was shown);
 * it is ignored.
 */
export const priceCellSchema = z.object({
  service_variant_id: z.uuid().nullish(),
  employee_id: z.uuid().nullish(),
  price_amount: z.int().min(0).nullable(),
  duration_minutes: z.int().min(1).nullish(),
  inherited_from_branch: z.boolean().optional(),
});

/** `PriceGrid.scheduled[]` — one future date with the whole grid effective from it. */
export const scheduledPriceGridSchema = z.strictObject({
  effective_from: wireDate,
  cells: z.array(priceCellSchema),
});

/** `PriceGrid` — P2.PRC.01 (and the answer of P2.PRC.02 / 04 / 05 as of today). */
export const priceGridSchema = z.strictObject({
  branch_id: z.uuid(),
  location_type: codeOf(LocationType),
  as_of: wireDate,
  effective_from: wireDate.nullable(),
  effective_to: wireDate.nullable(),
  cells: z.array(priceCellSchema),
  scheduled: z.array(scheduledPriceGridSchema),
});

/** `PriceRow` — one stored row of a cell for P2.PRC.03; withdrawn rows carry `archived_at`. */
export const priceRowSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  service_variant_id: z.uuid().nullable(),
  location_type: codeOf(LocationType),
  employee_id: z.uuid().nullable(),
  price_amount: z.int().min(0),
  duration_minutes: z.int().nullable(),
  effective_from: wireDate,
  effective_to: wireDate.nullable(),
  created_at: wireDateTime,
  archived_at: wireDateTime.nullable(),
});

/** `PriceRowPage` — `{ items, next_cursor, total }` (API-DATA-08); `total` is always null here. */
export const priceRowPageSchema = z.strictObject({
  items: z.array(priceRowSchema),
  next_cursor: z.string().nullable(),
  total: z.int().nullable(),
});

/** P2.PRC.01 query: the branch, the location (default 1) and `as_of` (default today, MMT). */
export const priceGridQuerySchema = z.object({
  branch_id: z.uuid(),
  location_type: queryLocation,
  as_of: wireDate.optional(),
});

/** P2.PRC.03 query: the cell filters and the page (`limit` 1 – 100, default 25). */
export const priceHistoryQuerySchema = listQuerySchema.extend({
  branch_id: z.uuid(),
  location_type: queryLocation,
  service_variant_id: z.uuid().optional(),
  employee_id: z.uuid().optional(),
});

/** P2.PRC.02 body — replaces the whole grid of a branch and location from `effective_from` (≥ 1 cell). */
export const priceGridWriteSchema = z.object({
  branch_id: z.uuid(),
  location_type: locationType,
  effective_from: wireDate,
  cells: z.array(priceCellSchema).min(1),
});

/** P2.PRC.04 body — the grid effective today at `from_branch_id` becomes the target's grid from a date. */
export const priceCopyRequestSchema = z.object({
  from_branch_id: z.uuid(),
  to_branch_id: z.uuid(),
  location_type: locationType,
  effective_from: wireDate,
});

/** P2.PRC.05 body — the scheduled grid that starts on `effective_from`. */
export const priceWithdrawRequestSchema = z.object({
  branch_id: z.uuid(),
  location_type: locationType,
  effective_from: wireDate,
});

/** A boolean query flag: `true` or `false` only; absent = false. */
const queryFlag = z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false);

/**
 * P1.EMP.09 query: the branch (omitted = the caller's read scope), the repeatable `service_id`, `home` and
 * `date` (default today, MMT).
 */
export const pickableQuerySchema = z.object({
  branch_id: z.uuid().optional(),
  service_id: repeated(z.uuid()).optional(),
  home: queryFlag,
  date: wireDate.optional(),
});

/** `EmployeePick` — P1.EMP.09: `EmployeeRef` plus the name in the caller's language and the branches on the date. */
export const employeePickSchema = z.strictObject({
  id: z.uuid(),
  employee_code: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  photo_url: z.string().nullable(),
  display_name: z.string(),
  branch_ids: z.array(z.uuid()),
});

export type PriceCellDto = z.infer<typeof priceCellSchema>;
export type PriceGridDto = z.infer<typeof priceGridSchema>;
export type ScheduledPriceGridDto = z.infer<typeof scheduledPriceGridSchema>;
export type PriceRowDto = z.infer<typeof priceRowSchema>;
export type PriceRowPageDto = z.infer<typeof priceRowPageSchema>;
export type PriceGridQuery = z.infer<typeof priceGridQuerySchema>;
export type PriceHistoryQuery = z.infer<typeof priceHistoryQuerySchema>;
export type PriceGridWrite = z.infer<typeof priceGridWriteSchema>;
export type PriceCopyRequest = z.infer<typeof priceCopyRequestSchema>;
export type PriceWithdrawRequest = z.infer<typeof priceWithdrawRequestSchema>;
export type PickableQuery = z.infer<typeof pickableQuerySchema>;
export type EmployeePickDto = z.infer<typeof employeePickSchema>;
