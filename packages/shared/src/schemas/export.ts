import { z } from 'zod';

import {
  EXPORT_STATUSES,
  ExportFormat,
  ExportKind,
  ExportSize,
  isPosterKind,
} from '../constants/export.js';
import { codeOf, wireDateTime } from './wire.js';

// The export DTOs of OpenAPI Part 8 (P8.EXP.01 - 04 · API-ERR-03 · CG-API-03 · add-data-export design D2 / D6).
// The download link of P8.EXP.04 answers the `SignedUrl` of the attachments schemas.

/**
 * P8.EXP.01 body. `kind`, `format` and `size` are the numeric codes of `ExportKind`, `ExportFormat` and
 * `ExportSize` (API Part 8 v1.5, owner answer of 03/Dec/2026); `key` is at most the 60 characters of
 * `exports.key`. A list or report names its `key` (whether a source registered it is the service's
 * 400); a poster is PDF only and needs `branch_id` and `size`. A missing member is `invalid_type` on the
 * member, a format a poster does not allow is `custom` on `format` (spec "Only registered kinds, keys and
 * formats are accepted"). `language` is left out to mean the caller's `ui_language`.
 */
export const exportCreateSchema = z
  .object({
    kind: codeOf(ExportKind),
    key: z.string().min(1).max(60).optional(),
    format: codeOf(ExportFormat),
    query: z.record(z.string(), z.unknown()).optional(),
    branch_id: z.uuid().optional(),
    size: codeOf(ExportSize).optional(),
    language: z.literal([1, 2]).optional(),
  })
  .superRefine((value, ctx) => {
    if (isPosterKind(value.kind)) {
      if (value.format !== ExportFormat.PDF) {
        ctx.addIssue({ code: 'custom', input: value.format, path: ['format'] });
      }
      if (value.branch_id === undefined) {
        ctx.addIssue({
          code: 'invalid_type',
          expected: 'string',
          input: undefined,
          path: ['branch_id'],
        });
      }
      if (value.size === undefined) {
        ctx.addIssue({
          code: 'invalid_type',
          expected: 'number',
          input: undefined,
          path: ['size'],
        });
      }
    } else if (value.key === undefined) {
      ctx.addIssue({ code: 'invalid_type', expected: 'string', input: undefined, path: ['key'] });
    }
  });

/** OpenAPI Part 8 `Export` (P8.EXP.01 202 · P8.EXP.02 / 03). No storage key and no URL (CG-SEC-10). */
export const exportSchema = z.strictObject({
  id: z.uuid(),
  kind: codeOf(ExportKind),
  key: z.string().nullish(),
  format: codeOf(ExportFormat),
  status: z.enum(EXPORT_STATUSES),
  row_count: z.int().nullish(),
  truncated: z.boolean(),
  file_name: z.string().nullish(),
  size_bytes: z.int().nullish(),
  error_code: z.string().nullish(),
  /** The numeric context of the failed code (`max_days`, `row_count`, `max_rows`); numbers only. */
  error_params: z.record(z.string(), z.number()).nullish(),
  created_at: wireDateTime,
  completed_at: wireDateTime.nullish(),
  expires_at: wireDateTime.nullish(),
});

export type ExportCreate = z.infer<typeof exportCreateSchema>;
export type ExportDto = z.infer<typeof exportSchema>;
