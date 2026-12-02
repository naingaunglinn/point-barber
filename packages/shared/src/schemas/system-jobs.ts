import { z } from 'zod';

import { JOB_NAMES } from '../constants/jobs.js';

// P1.SYS.05 — the jobs status of the admin Jobs panel (add-jobs-panel design D4 · OpenAPI Part 1
// `/system/jobs`). Strict: a job `data` value, an `output`, an error text or an id fails the parse
// (CG-SEC-06). A member with no value is absent, never null (owner JP3).
const time = z.iso.datetime({ offset: true });

export const BACKUP_KINDS = ['daily', 'weekly', 'restore_test'] as const;

export const systemJobItemSchema = z.strictObject({
  name: z.enum(JOB_NAMES),
  schedule: z.string().optional(),
  last_success_at: time.optional(),
  last_failure_at: time.optional(),
  failures_24h: z.number().int().nonnegative(),
  queued: z.number().int().nonnegative(),
});

export const systemBackupSchema = z.strictObject({
  kind: z.enum(BACKUP_KINDS),
  last_success_at: time.optional(),
  last_failure_at: time.optional(),
});

export const systemJobsSchema = z.strictObject({
  items: z.array(systemJobItemSchema),
  backups: z.array(systemBackupSchema),
});

export type SystemJobItem = z.infer<typeof systemJobItemSchema>;
export type SystemBackup = z.infer<typeof systemBackupSchema>;
export type SystemJobs = z.infer<typeof systemJobsSchema>;
