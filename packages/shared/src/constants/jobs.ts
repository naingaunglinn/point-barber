// The background jobs of ADR-002 (add-jobs-panel design D1): the 18 names in the order of the ADR-002
// table — the order of GET /v1/system/jobs (P1.SYS.05) — with the owning API part, the cron expressions
// (Asia/Yangon, D-PLT-15) and whether a dead letter raises `job.failed` (D-NTF-03). A change that adds a
// queue to db/scripts/queues.mjs adds its row here in the same pull request.

export const JOB_NAMES = [
  'shifts.generate',
  'booking.noshow_alarm',
  'booking.noshow_autocancel',
  'attendance.detect_exceptions',
  'closing.month_end_must_return',
  'stock.reconcile_levels',
  'notifications.purge',
  'backup.watchdog',
  'uploads.purge',
  'exports.purge',
  'integrity.check_weekly',
  'auth.cleanup',
  'site.revalidate',
  'receipt.render',
  'export.run',
  'import.run',
  'sync.code_tables',
  'email.send',
] as const;

export type JobName = (typeof JOB_NAMES)[number];

export interface JobCatalogueEntry {
  /** The API part that owns the job (ADR-002 "Owner part"). */
  readonly owner_part: number;
  /** Cron expressions in table order; empty for a job with no cron. */
  readonly cron: readonly string[];
  /** True when a dead letter of the job raises `job.failed` (ADR-002 "Retry · dead letter"). */
  readonly dead_letter: boolean;
}

export const JOB_CATALOGUE: Readonly<Record<JobName, JobCatalogueEntry>> = {
  'shifts.generate': { owner_part: 2, cron: ['30 0 * * *'], dead_letter: true },
  'booking.noshow_alarm': { owner_part: 3, cron: [], dead_letter: true },
  'booking.noshow_autocancel': { owner_part: 3, cron: [], dead_letter: true },
  'attendance.detect_exceptions': {
    owner_part: 5,
    cron: ['*/15 * * * *', '55 23 * * *'],
    dead_letter: true,
  },
  'closing.month_end_must_return': { owner_part: 7, cron: ['0 1 * * *'], dead_letter: true },
  'stock.reconcile_levels': { owner_part: 6, cron: ['30 1 * * *'], dead_letter: true },
  'notifications.purge': { owner_part: 8, cron: ['0 2 * * *'], dead_letter: true },
  'backup.watchdog': { owner_part: 8, cron: ['0 6 * * *'], dead_letter: true },
  'uploads.purge': { owner_part: 8, cron: ['0 * * * *'], dead_letter: true },
  'exports.purge': { owner_part: 8, cron: ['0 * * * *'], dead_letter: true },
  'integrity.check_weekly': { owner_part: 8, cron: ['0 5 * * 1'], dead_letter: true },
  'auth.cleanup': { owner_part: 1, cron: ['0 * * * *'], dead_letter: false },
  'site.revalidate': { owner_part: 8, cron: [], dead_letter: false },
  'receipt.render': { owner_part: 4, cron: [], dead_letter: true },
  'export.run': { owner_part: 8, cron: [], dead_letter: false },
  'import.run': { owner_part: 8, cron: [], dead_letter: false },
  'sync.code_tables': { owner_part: 1, cron: [], dead_letter: true },
  'email.send': { owner_part: 1, cron: [], dead_letter: false },
};

export const isJobName = (name: string): name is JobName =>
  (JOB_NAMES as readonly string[]).includes(name);
