import { z } from 'zod';

import {
  EXPORT_FORMATS,
  EXPORT_KINDS,
  EXPORT_POSTER_KINDS,
  EXPORT_POSTER_SIZES,
  EXPORT_STATUSES,
} from '../constants/export.js';
import { wireDateTime } from './wire.js';

// The export DTOs of OpenAPI Part 8 (P8.EXP.01 - 04 · API-ERR-03 · CG-API-03 · add-data-export design D2 / D6).
// The download link of P8.EXP.04 answers the `SignedUrl` of the attachments schemas.

const isPoster = (kind: (typeof EXPORT_KINDS)[number]) =>
  (EXPORT_POSTER_KINDS as readonly string[]).includes(kind);

/**
 * P8.EXP.01 body. A list or report names its `key` (whether a source registered it is the service's
 * 400); a poster is PDF only and needs `branch_id` and `size`. A missing member is `invalid_type` on the
 * member, a format a poster does not allow is `custom` on `format` (spec "Only registered kinds, keys and
 * formats are accepted"). `language` is left out to mean the caller's `ui_language`.
 */
export const exportCreateSchema = z
  .object({
    kind: z.enum(EXPORT_KINDS),
    key: z.string().min(1).max(64).optional(),
    format: z.enum(EXPORT_FORMATS),
    query: z.record(z.string(), z.unknown()).optional(),
    branch_id: z.uuid().optional(),
    size: z.enum(EXPORT_POSTER_SIZES).optional(),
    language: z.literal([1, 2]).optional(),
  })
  .superRefine((value, ctx) => {
    if (isPoster(value.kind)) {
      if (value.format !== 'pdf') {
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
          expected: 'string',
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
  kind: z.string(),
  key: z.string().nullish(),
  format: z.enum(EXPORT_FORMATS),
  status: z.enum(EXPORT_STATUSES),
  row_count: z.int().nullish(),
  truncated: z.boolean(),
  file_name: z.string().nullish(),
  size_bytes: z.int().nullish(),
  error_code: z.string().nullish(),
  created_at: wireDateTime,
  completed_at: wireDateTime.nullish(),
  expires_at: wireDateTime.nullish(),
});

export type ExportCreate = z.infer<typeof exportCreateSchema>;
export type ExportDto = z.infer<typeof exportSchema>;
