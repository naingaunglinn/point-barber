import { BackupRunKind, BackupRunStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { restorableState } from './restorable.js';

// add-backup-restore task 2.6 — "A run is restorable only while it is a successful DAILY or WEEKLY inside
// its retention" (P8-RULE-10 · P8.BAK.01): 30 d for a daily, 365 d for a weekly, to the second.
const at = (local: string) => new Date(`${local}+06:30`);
const ok = BackupRunStatus.SUCCESS;

describe('add-backup-restore · restorableState', () => {
  it('Scenario: inside the 30 days (29 d 23 h 59 min 59 s) and exactly 30 days', () => {
    const run = { kind: BackupRunKind.DAILY, status: ok, started_at: at('2026-09-05T03:00:05') };
    expect(restorableState(run, at('2026-10-05T03:00:04'))).toStrictEqual({
      restorable: true,
      reason: null,
    });
    expect(restorableState(run, at('2026-10-05T03:00:05'))).toStrictEqual({
      restorable: false,
      reason: 'retention_expired',
    });
  });

  it('Scenario: a weekly copy lasts 365 days', () => {
    const run = { kind: BackupRunKind.WEEKLY, status: ok, started_at: at('2025-10-05T03:00:10') };
    expect(restorableState(run, at('2026-10-05T03:00:09')).restorable).toBe(true);
    expect(restorableState(run, at('2026-10-05T03:00:10'))).toStrictEqual({
      restorable: false,
      reason: 'retention_expired',
    });
  });

  it('Scenario: a failed run, a test and a restore', () => {
    const now = at('2026-10-05T10:00:00');
    const started_at = at('2026-10-05T03:00:00');
    expect(
      restorableState(
        { kind: BackupRunKind.DAILY, status: BackupRunStatus.FAILED, started_at },
        now,
      ).reason,
    ).toBe('not_success');
    expect(
      restorableState({ kind: BackupRunKind.RESTORE_TEST, status: ok, started_at }, now).reason,
    ).toBe('kind');
    expect(
      restorableState({ kind: BackupRunKind.RESTORE, status: ok, started_at }, now).reason,
    ).toBe('kind');
  });

  it('Scenario: precedence kind, then not_success, then retention_expired', () => {
    const old = at('2020-01-01T03:00:00');
    const now = at('2026-10-05T10:00:00');
    const failed = BackupRunStatus.FAILED;
    expect(
      restorableState({ kind: BackupRunKind.RESTORE, status: failed, started_at: old }, now).reason,
    ).toBe('kind');
    expect(
      restorableState({ kind: BackupRunKind.DAILY, status: failed, started_at: old }, now).reason,
    ).toBe('not_success');
    expect(
      restorableState({ kind: BackupRunKind.DAILY, status: ok, started_at: old }, now).reason,
    ).toBe('retention_expired');
  });
});
