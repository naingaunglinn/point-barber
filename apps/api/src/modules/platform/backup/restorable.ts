import { BackupRunKind, BackupRunStatus, type BackupRestorableReason } from '@point/shared';

// P8-RULE-10 · P8.BAK.01 · D-DAT-03 — a run is restorable only while it is a successful DAILY or WEEKLY inside
// its retention: 30 × 24 hours for a daily, 365 × 24 hours for a weekly, counted from `started_at`. One pure
// function for the list, the detail and the authorisation (add-backup-restore reading 2 / 3).

const DAY_MS = 86_400_000;

/** Retention in days by kind; only these two kinds can be restored. */
export const BACKUP_RETENTION_DAYS: Readonly<Record<number, number>> = {
  [BackupRunKind.DAILY]: 30,
  [BackupRunKind.WEEKLY]: 365,
};

export interface RestorableRun {
  readonly kind: number;
  readonly status: number;
  readonly started_at: Date;
}

export type RestorableState =
  | { readonly restorable: true; readonly reason: null }
  | { readonly restorable: false; readonly reason: BackupRestorableReason };

/** Precedence of the reasons: `kind`, then `not_success`, then `retention_expired`. */
export function restorableState(run: RestorableRun, now: Date): RestorableState {
  const days = BACKUP_RETENTION_DAYS[run.kind];
  if (days === undefined) return { restorable: false, reason: 'kind' };
  if (run.status !== BackupRunStatus.SUCCESS) return { restorable: false, reason: 'not_success' };
  if (now.getTime() - run.started_at.getTime() >= days * DAY_MS) {
    return { restorable: false, reason: 'retention_expired' };
  }
  return { restorable: true, reason: null };
}
