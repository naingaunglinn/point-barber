import { z } from 'zod';

import { IMPORT_ENTITY_TYPES, IMPORT_PROCESSING, ImportSource } from '../constants/import.js';
import { ImportJobRowStatus, ImportJobStatus } from '../constants/status.js';
import { attachmentSchema } from './attachments.js';
import { codeOf, userRefSchema, wireDate, wireDateTime } from './wire.js';

// The import DTOs of OpenAPI Part 8 (P8.IMP.03 / 05 / 07 · API-ERR-03 · CG-API-03 · add-data-import design D1).

/** `ImportOptions`: `create_missing_categories` is true by default (OpenAPI Part 8). */
export const importOptionsSchema = z.strictObject({
  sheet_name: z.string().nullish(),
  effective_from: wireDate.nullish(),
  create_missing_categories: z.boolean().default(true),
});

/** P8.IMP.03 body. */
export const importCreateSchema = z.strictObject({
  source: codeOf(ImportSource),
  entity_type: z.enum(IMPORT_ENTITY_TYPES),
  file_attachment_id: z.uuid(),
  options: importOptionsSchema.optional(),
});

/** P8.IMP.05 body: `{ target_field: column header }`; whether the targets are complete is the service's 422. */
export const importMappingSchema = z.strictObject({
  mapping: z.record(z.string(), z.string()),
  options: importOptionsSchema.optional(),
});

/** OpenAPI Part 8 `ImportJob` (P8.IMP.03 - 06 / 09 / 10). No storage key and no URL (CG-SEC-10). */
export const importJobSchema = z.strictObject({
  id: z.uuid(),
  source: codeOf(ImportSource),
  entity_type: z.enum(IMPORT_ENTITY_TYPES),
  status: codeOf(ImportJobStatus),
  processing: z.enum(IMPORT_PROCESSING).nullable(),
  file: attachmentSchema,
  headers: z.array(z.string()),
  mapping: z.record(z.string(), z.string()).nullish(),
  suggested_mapping: z.record(z.string(), z.string()).optional(),
  options: importOptionsSchema.nullish(),
  total_rows: z.int(),
  valid_rows: z.int(),
  error_rows: z.int(),
  imported_rows: z.int(),
  skipped_rows: z.int(),
  error_message: z.string().nullish(),
  created_by: userRefSchema,
  created_at: wireDateTime,
  validated_at: wireDateTime.nullish(),
  confirmed_at: wireDateTime.nullish(),
  confirmed_by: userRefSchema.nullish(),
  cancelled_at: wireDateTime.nullish(),
  updated_at: wireDateTime,
});

/** What a VALID row will do, computed on read (P8-RULE-07): never stored. */
export const importRowOutcomeSchema = z.strictObject({
  kind: z.enum(['create', 'reuse_existing', 'duplicate_in_file']),
  entity_id: z.uuid().nullish(),
  first_row: z.int().nullish(),
});

/** OpenAPI Part 8 `ImportRow` (P8.IMP.07): `mapped_data` and `outcome` are computed on read. */
export const importRowSchema = z.strictObject({
  row_number: z.int(),
  status: codeOf(ImportJobRowStatus),
  raw_data: z.record(z.string(), z.unknown()),
  mapped_data: z.record(z.string(), z.unknown()).optional(),
  errors: z.array(z.strictObject({ column: z.string(), message_key: z.string() })),
  outcome: importRowOutcomeSchema.nullish(),
  entity_id: z.uuid().nullish(),
});

/** The value kinds a cell is normalised to (add-data-import task 2.6 · design D3). */
export const IMPORT_COLUMN_KINDS = [
  'text',
  'phone',
  'money',
  'integer',
  'date',
  'yes_no',
  'list',
] as const;
export type ImportColumnKind = (typeof IMPORT_COLUMN_KINDS)[number];

/**
 * One target field of an importer: the template header and the mapping target (design D1). `max` is the
 * longest text the column holds, where the owning schema bounds it.
 */
export interface ColumnSpec {
  readonly target: string;
  readonly required: boolean;
  readonly kind: ImportColumnKind;
  readonly max?: number;
}

export type ImportCreate = z.infer<typeof importCreateSchema>;
export type ImportMapping = z.infer<typeof importMappingSchema>;
export type ImportOptions = z.infer<typeof importOptionsSchema>;
export type ImportJobDto = z.infer<typeof importJobSchema>;
export type ImportRowDto = z.infer<typeof importRowSchema>;
