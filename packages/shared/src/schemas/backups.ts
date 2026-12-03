import { z } from 'zod';

import { BackupRunKind, BackupRunStatus } from '../constants/status.js';
import { optionalText } from '../settings/text-mm-en.js';
import { listQuerySchema } from './list-query.js';
import { codeOf, repeated, wireDate, wireDateTime } from './wire.js';

// add-backup-restore — the request schemas of P8.BAK.01 – 04 and P8.INT.01 / 02 (API Part 8 §14 · OpenAPI
// Part 8 `RestoreAuthorize`, `BackupRunStart`, `BackupRunFinish`). Request objects are plain z.object: an
// unknown member is stripped (CG-API-03). A failed bound is the Zod issue name (`too_small` / `too_big` /
// `invalid_type`, API-ERR-03). The API validates first with the rules of the `backup_runs` CHECKs, so a
// client sees 400 `validation` and the database error stays a bug (design D3).

export const BackupLimits = {
  REASON_MAX: 1_000,
  ERROR_MESSAGE_MAX: 1_000,
  LOCATION_MAX: 500,
  CHECKSUM_MAX: 128,
  MAINTENANCE_MESSAGE_MAX: 200,
} as const;

/** A free-text reason: trimmed, 1 – 1,000 characters. A blank one is answered 400 `reason_required` (P8-RULE-10). */
export const backupReasonSchema = z.string().trim().min(1).max(BackupLimits.REASON_MAX);

const kindCodes = repeated(z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(BackupRunKind)));
const statusCodes = repeated(
  z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(BackupRunStatus)),
);

/** P8.BAK.01 query: `kind` 1 – 4 and `status` 1 – 3 repeatable, `from` / `to` Myanmar dates, `limit` 1 – 100. */
export const backupListQuerySchema = listQuerySchema.extend({
  kind: kindCodes.optional(),
  status: statusCodes.optional(),
  from: wireDate.optional(),
  to: wireDate.optional(),
});

/**
 * P8.BAK.03 body (OpenAPI `RestoreAuthorize`): the reason, the date of the chosen backup typed again (the
 * match against the run is the service's, 422 `confirm_mismatch`), and the two maintenance texts, each
 * trimmed, empty → null, at most 200 characters (owner BK1 = A, 20/Nov/2026).
 */
export const restoreAuthorizeSchema = z.object({
  reason: backupReasonSchema,
  confirm_backup_date: wireDate,
  maintenance_message_mm: optionalText(BackupLimits.MAINTENANCE_MESSAGE_MAX),
  maintenance_message_en: optionalText(BackupLimits.MAINTENANCE_MESSAGE_MAX),
});

/** P8.BAK.04 body: the reason of the cancel (a blank one is `reason_required`). */
export const backupCancelSchema = z.object({ reason: backupReasonSchema });

const RUN_KINDS_REPORTED = [
  BackupRunKind.DAILY,
  BackupRunKind.WEEKLY,
  BackupRunKind.RESTORE_TEST,
] as const;

/**
 * P8.INT.01 body: kind 1 – 3 (kind 4 only comes from P8.BAK.03 — 400); `performed_by_user_id` and `reason`
 * only with kind 3, a test started by hand (`backup_runs_restore_chk`).
 */
export const backupRunStartSchema = z
  .object({
    id: z.uuid(),
    kind: z.literal(RUN_KINDS_REPORTED),
    started_at: wireDateTime,
    location: z.string().min(1).max(BackupLimits.LOCATION_MAX).optional(),
    performed_by_user_id: z.uuid().optional(),
    reason: backupReasonSchema.optional(),
  })
  .superRefine((body, ctx) => {
    if (body.kind === BackupRunKind.RESTORE_TEST) return;
    for (const field of ['performed_by_user_id', 'reason'] as const) {
      if (body[field] !== undefined) {
        ctx.addIssue({ code: 'custom', path: [field], message: 'only_with_restore_test' });
      }
    }
  });

/**
 * P8.INT.02 body: status 2 or 3; `error_message` at most 1,000 characters, required (non-blank) for FAILED
 * and absent for SUCCESS (`backup_runs_status_fields_chk`). `finished_at` not before `started_at` is the
 * service's check: it needs the stored run.
 */
export const backupRunFinishSchema = z
  .object({
    status: z.literal([BackupRunStatus.SUCCESS, BackupRunStatus.FAILED]),
    finished_at: wireDateTime,
    size_bytes: z.int().min(0).optional(),
    location: z.string().min(1).max(BackupLimits.LOCATION_MAX).optional(),
    checksum: z.string().min(1).max(BackupLimits.CHECKSUM_MAX).optional(),
    error_message: z.string().trim().max(BackupLimits.ERROR_MESSAGE_MAX).nullish(),
  })
  .superRefine((body, ctx) => {
    const message = body.error_message ?? '';
    if (body.status === BackupRunStatus.FAILED && message === '') {
      ctx.addIssue({ code: 'custom', path: ['error_message'], message: 'required_for_failed' });
    }
    if (body.status === BackupRunStatus.SUCCESS && message !== '') {
      ctx.addIssue({ code: 'custom', path: ['error_message'], message: 'forbidden_for_success' });
    }
  });

export type BackupListQuery = z.infer<typeof backupListQuerySchema>;
export type RestoreAuthorizeBody = z.infer<typeof restoreAuthorizeSchema>;
export type BackupCancelBody = z.infer<typeof backupCancelSchema>;
export type BackupRunStartBody = z.infer<typeof backupRunStartSchema>;
export type BackupRunFinishBody = z.infer<typeof backupRunFinishSchema>;
