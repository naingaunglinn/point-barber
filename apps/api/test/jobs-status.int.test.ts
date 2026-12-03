import { JOB_NAMES } from '@point/shared';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Jobs } from '../src/modules/platform/jobs/jobs.service.js';
import { BackupStatus } from '../src/modules/platform/system/backup-status.js';
import { backupRun, jobRow, ownerBoss } from './builders/jobs.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-jobs-panel tasks 1.4 and 1.6 — `Jobs.status` over rows written by `jobRow` and `BackupStatus.summary`
// over rows written by `backupRun` (spec "Failures in 24 hours …", "Queued counts …", "Last success and last
// failure …", "Backups show the last success and failure of three kinds …"). Clock of the fixture day:
// Monday 05/Oct/2026 11:00 AM MMT.
const mmt = (local: string) => new Date(`${local}+06:30`);
const NOW = mmt('2026-10-05T11:00:00');

let s: SeededApp;
let boss: PgBoss;
beforeAll(async () => {
  s = await seededApp(NOW);
  boss = await ownerBoss(s.db.ownerUrl);
});
afterAll(async () => {
  await boss.stop({ graceful: false });
  await s.close();
});

const status = (names: readonly string[], now: Date) => s.app.get(Jobs).status(names, now);
const of = async (name: string, now: Date) => (await status([name], now))[0];

describe('add-jobs-panel · Jobs.status', () => {
  it('Scenario: The limit counts, one second later the oldest drops out', async () => {
    for (const [i, at] of ['10:59:59', '11:00:00', '11:00:01'].entries()) {
      await jobRow(boss, 'receipt.render', 'failed', {
        id: `0199a3f2-7c1e-7b3a-9d4e-0000000000a${i + 1}`,
        completedOn: mmt(`2026-10-04T${at}`),
      });
    }
    expect(await of('receipt.render', NOW)).toMatchObject({
      failures_24h: 2,
      last_failure_at: mmt('2026-10-04T11:00:01'),
      last_success_at: null,
    });
    expect(await of('receipt.render', mmt('2026-10-05T11:00:01'))).toMatchObject({
      failures_24h: 1,
    });
  });

  it('Scenario: Delayed alarms are queued, an active job is not', async () => {
    for (const at of ['12:00:00', '14:15:00', '16:00:00']) {
      await jobRow(boss, 'booking.noshow_alarm', 'created', {
        startAfter: mmt(`2026-10-05T${at}`),
      });
    }
    await jobRow(boss, 'booking.noshow_alarm', 'retry');
    await jobRow(boss, 'booking.noshow_alarm', 'active');
    expect(await of('booking.noshow_alarm', NOW)).toMatchObject({ queued: 4, failures_24h: 0 });
  });

  it('Scenario: Only an active job', async () => {
    await jobRow(boss, 'export.run', 'active');
    expect(await of('export.run', NOW)).toMatchObject({ queued: 0, failures_24h: 0 });
  });

  it('Scenario: Both times, and a retry in progress sets no failure', async () => {
    await jobRow(boss, 'auth.cleanup', 'completed', { completedOn: mmt('2026-10-05T10:00:02') });
    await jobRow(boss, 'site.revalidate', 'failed', { completedOn: mmt('2026-10-05T09:15:00') });
    await jobRow(boss, 'site.revalidate', 'completed', { completedOn: mmt('2026-10-05T10:37:00') });
    await jobRow(boss, 'email.send', 'retry', { id: '0199a3f2-7c1e-7b3a-9d4e-0000000000a9' });
    expect(await of('auth.cleanup', NOW)).toMatchObject({
      last_success_at: mmt('2026-10-05T10:00:02'),
      last_failure_at: null,
    });
    expect(await of('site.revalidate', NOW)).toMatchObject({
      last_success_at: mmt('2026-10-05T10:37:00'),
      last_failure_at: mmt('2026-10-05T09:15:00'),
      failures_24h: 1,
    });
    expect(await of('email.send', NOW)).toMatchObject({
      last_failure_at: null,
      failures_24h: 0,
      queued: 1,
    });
  });

  it('a name with no row is absent from the result', async () => {
    const names = (await status(JOB_NAMES, NOW)).map((row) => row.name);
    expect(names).not.toContain('import.run');
    expect(names).toContain('receipt.render');
  });
});

describe('add-jobs-panel · BackupStatus.summary', () => {
  it('Scenario: three entries in order, a restore and a running row ignored', async () => {
    await backupRun(s.prisma, 1, 2, mmt('2026-10-05T03:02:10'));
    await backupRun(s.prisma, 1, 3, mmt('2026-10-03T03:00:20'));
    await backupRun(s.prisma, 2, 2, mmt('2026-10-04T03:10:00'));
    await backupRun(s.prisma, 3, 2, mmt('2026-10-01T04:21:30'));
    await backupRun(s.prisma, 4, 2, mmt('2026-10-02T10:00:00'));
    await backupRun(s.prisma, 1, 1, null, mmt('2026-10-05T11:00:00'));
    expect(await s.app.get(BackupStatus).summary()).toStrictEqual([
      {
        kind: 'daily',
        last_success_at: mmt('2026-10-05T03:02:10'),
        last_failure_at: mmt('2026-10-03T03:00:20'),
      },
      { kind: 'weekly', last_success_at: mmt('2026-10-04T03:10:00'), last_failure_at: null },
      { kind: 'restore_test', last_success_at: mmt('2026-10-01T04:21:30'), last_failure_at: null },
    ]);
  });
});
