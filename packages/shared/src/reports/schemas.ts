import { z } from 'zod';

import { wireAmount, wireDate, wireDateTime } from '../schemas/wire.js';
import { REPORT_KEYS } from './keys.js';

// The result shapes of OpenAPI Part 8 (`ReportResult`, `Metric`, `ReportTable`, `ReportCatalogItem`) —
// add-reports-sales task 1.3 · P8-RULE-14. Money members are whole MMK integers; a response schema is a
// strictObject so a member that is not in the contract fails the contract test.

export const reportKeySchema = z.enum(REPORT_KEYS);

export const METRIC_UNITS = ['money', 'count', 'percent', 'minutes', 'days', 'quantity'] as const;

export const metricComparisonSchema = z.strictObject({
  previous_value: z.number().nullable(),
  change_percent: z.number().nullable(),
  previous_from: wireDate,
  previous_to: wireDate,
});

export const metricSchema = z.strictObject({
  key: z.string(),
  value: z.number().nullable(),
  unit: z.enum(METRIC_UNITS),
  comparison: metricComparisonSchema.nullable(),
});

export const COLUMN_TYPES = [
  'string',
  'money',
  'count',
  'percent',
  'date',
  'datetime',
  'minutes',
  'quantity',
  'employee',
  'branch',
  'boolean',
] as const;

export const reportColumnSchema = z.strictObject({
  key: z.string(),
  type: z.enum(COLUMN_TYPES),
  label_key: z.string(),
});

export const reportTableSchema = z.strictObject({
  key: z.string(),
  columns: z.array(reportColumnSchema),
  rows: z.array(z.record(z.string(), z.unknown())),
  totals: z.record(z.string(), z.unknown()).nullable(),
  next_cursor: z.string().nullable(),
  total_rows: z.int().nullable().optional(),
});

export const reportResultSchema = z.strictObject({
  report_key: reportKeySchema,
  period: z.strictObject({ from: wireDate, to: wireDate }),
  scope: z.strictObject({
    level: z.enum(['company', 'branches']),
    branch_ids: z.array(z.uuid()),
  }),
  filters: z.record(z.string(), z.unknown()),
  summary: z.array(metricSchema),
  breakdowns: z.array(reportTableSchema),
  detail: reportTableSchema.nullable(),
  flags: z.array(
    z.strictObject({ code: z.string(), count: z.int(), amount: wireAmount.nullable().optional() }),
  ),
  notes: z.array(
    z.strictObject({ code: z.string(), params: z.record(z.string(), z.unknown()).optional() }),
  ),
  generated_at: wireDateTime,
});

export const reportCatalogItemSchema = z.strictObject({
  key: reportKeySchema,
  number: z.int().min(1).max(10),
  path: z.string(),
  code: z.string(),
  level: z.enum(['branch', 'mixed', 'private']),
  default_preset: z.enum(['today', 'this_month']),
  filters: z.array(z.string()),
  details: z.array(z.string()),
  export_allowed: z.boolean(),
});

export const reportCatalogSchema = z.strictObject({ items: z.array(reportCatalogItemSchema) });

export type Metric = z.infer<typeof metricSchema>;
export type ReportColumn = z.infer<typeof reportColumnSchema>;
export type ReportTable = z.infer<typeof reportTableSchema>;
export type ReportResult = z.infer<typeof reportResultSchema>;
export type ReportCatalogItem = z.infer<typeof reportCatalogItemSchema>;
