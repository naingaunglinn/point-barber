// The pg-boss queues the one migrate step creates (ADR-002 · add-jobs-panel design D1), in a file of their
// own so that the catalogue test can read them. A change that adds a queue adds it here and adds its row to
// JOB_CATALOGUE (packages/shared/src/constants/jobs.ts) in the same pull request.
const DAY = 86_400;
// ADR-002 job table: 3 retries for each of the three; completed jobs kept 30 days (action item 5).
export const QUEUE_OPTIONS = { retryLimit: 3, retryBackoff: true, deleteAfterSeconds: 30 * DAY };
// add-walkin-visit-checkout design D10: the receipt render, 3 attempts in all (2 retries).
// add-company-profile design D6: the website refresh (ADR-002 — retry 3); its handler comes with
// add-public-website-pages, until then the jobs wait.
// add-schedule-patterns design D5: the shift generation (ADR-002 — retry 3, nightly 00:30); its handler
// and its cron come with the job part of that change.
// add-cash-outs-returns design D3 · D9: the month-end charge of unreturned cash (ADR-002 — retry 3, nightly 01:00);
// its handler and its cron come with the job part of that change (A5).
// add-data-export design D4 / D6: the export run (ADR-002 — retry 3; completed jobs kept 48 hours, EXPORT_JOB_KEEP_HOURS).
// add-data-import design D6: the import validate / confirm run (ADR-002 — retry 3); a confirm of 10,000 rows takes longer
// than the pg-boss default expiry of 15 minutes, so the job may run 1 hour (IMPORT_JOB_EXPIRE_SECONDS; implementer bound).
// add-stock-levels-usage design D11: the nightly comparison of the stock levels with the ledger (retry 3, 01:30).
// add-attendance-records design D6 · ADR-002: the 15-minute ABSENT / automatic clock-out run and the 23:55 INCOMPLETE
// run share one queue (retry 3); its JOB_CATALOGUE row is there already, its handler and crons come with part A4.
// add-backup-restore D3 · ADR-002: the morning watchdog of the backups (retry 3, 06:00); its handler and its cron come
// with the notification part of that change (D).
// add-booking-noshow design D2 · ADR-002: the no-show alarm and the auto-cancel of a BOOKED booking (retry 3, delayed
// jobs sent with `startAfter` in the create transaction); their handlers come with part A2 and nothing sends to them
// before it (the NS-3 ★ release rule).
export const QUEUES = {
  'email.send': QUEUE_OPTIONS,
  'auth.cleanup': QUEUE_OPTIONS,
  'sync.code_tables': QUEUE_OPTIONS,
  'receipt.render': { ...QUEUE_OPTIONS, retryLimit: 2 },
  'site.revalidate': QUEUE_OPTIONS,
  'shifts.generate': QUEUE_OPTIONS,
  // add-jobs-panel design D5: the hourly purge of export files; 3 retries, 30 days kept.
  'exports.purge': QUEUE_OPTIONS,
  // add-attachments-upload design D11: the hourly purge of staging files and of the objects of deleted files.
  'uploads.purge': QUEUE_OPTIONS,
  // design D7: several thousand HEAD calls outlast pg-boss's 15-minute default expiry; one hour is the
  // implementer's bound, not a business rule.
  'integrity.check_weekly': { ...QUEUE_OPTIONS, expireInSeconds: 3600 },
  'closing.month_end_must_return': QUEUE_OPTIONS,
  'export.run': { ...QUEUE_OPTIONS, deleteAfterSeconds: 48 * 3600 },
  'import.run': { ...QUEUE_OPTIONS, expireInSeconds: 3_600 },
  'stock.reconcile_levels': QUEUE_OPTIONS,
  'attendance.detect_exceptions': QUEUE_OPTIONS,
  'backup.watchdog': QUEUE_OPTIONS,
  'booking.noshow_alarm': QUEUE_OPTIONS,
  'booking.noshow_autocancel': QUEUE_OPTIONS,
};
