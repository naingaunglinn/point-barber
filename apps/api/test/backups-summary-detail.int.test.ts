import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { BackupRuns } from '../src/modules/platform/index.js';
import { insertBackupRun } from './builders/backups.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-backup-restore tasks 2.5 / 2.7 — "The summary shows the last successes, the last restore test and the
// pending restore" and "One run is read with its performer and restorable flag" (P8.BAK.01 / 02 · P8-RULE-09 ·
// P8-RULE-10 · P8-RULE-16). The clock is 10:00 AM on 05/Oct/2026.
const LIST = '/api/v1/backups';
let s: SeededApp;
let cookie: string;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  cookie = (await s.signIn('E001')).cookie;
});
afterAll(() => s.close());
beforeEach(async () => {
  // hard-delete: CG-TEST-09 — backup_runs is not append-only; each scenario sets its own history
  await s.prisma.backup_runs.deleteMany({});
});

const summary = async (query = '') =>
  (await s.http.get(`${LIST}${query}`).set('Cookie', cookie)).body.summary as Record<
    string,
    unknown
  >;

describe('add-backup-restore · the summary of GET /v1/backups', () => {
  it('Scenario: a normal week', async () => {
    await insertBackupRun(s.prisma, {
      kind: 1,
      status: 2,
      startedAt: '2026-10-05T03:00:04+06:30',
      finishedAt: '2026-10-05T03:02:14+06:30',
    });
    await insertBackupRun(s.prisma, {
      kind: 2,
      status: 2,
      startedAt: '2026-10-04T03:00:10+06:30',
      finishedAt: '2026-10-04T03:04:20+06:30',
    });
    await insertBackupRun(s.prisma, {
      kind: 3,
      status: 2,
      startedAt: '2026-10-01T04:00:02+06:30',
      finishedAt: '2026-10-01T04:09:00+06:30',
    });
    expect(await summary()).toStrictEqual({
      last_daily_success_at: '2026-10-05T03:02:14+06:30',
      last_weekly_success_at: '2026-10-04T03:04:20+06:30',
      last_restore_test: { at: '2026-10-01T04:00:02+06:30', status: 2 },
      pending_restore_id: null,
    });
  });

  it('Scenario: an empty history gives nulls', async () => {
    expect(await summary()).toStrictEqual({
      last_daily_success_at: null,
      last_weekly_success_at: null,
      last_restore_test: null,
      pending_restore_id: null,
    });
  });

  it('Scenario: a failed test is still the last test', async () => {
    await insertBackupRun(s.prisma, {
      kind: 3,
      status: 2,
      startedAt: '2026-09-01T04:00:00+06:30',
      finishedAt: '2026-09-01T04:09:00+06:30',
    });
    await insertBackupRun(s.prisma, {
      kind: 3,
      status: 3,
      startedAt: '2026-10-01T04:00:02+06:30',
      finishedAt: '2026-10-01T04:01:00+06:30',
    });
    expect(await summary()).toMatchObject({
      last_restore_test: { at: '2026-10-01T04:00:02+06:30', status: 3 },
    });
  });

  it('Scenario: a pending restore is listed also under a kind=1 filter and does not depend on the page', async () => {
    const pending = await insertBackupRun(s.prisma, {
      kind: 4,
      status: 1,
      startedAt: '2026-10-05T09:50:00+06:30',
    });
    await insertBackupRun(s.prisma, {
      kind: 4,
      status: 3,
      startedAt: '2026-10-04T09:50:00+06:30',
      finishedAt: '2026-10-04T09:55:00+06:30',
    });
    expect(await summary('?kind=1')).toMatchObject({ pending_restore_id: pending });
    expect(await summary('?limit=1')).toMatchObject({ pending_restore_id: pending });
  });
});

describe('add-backup-restore · BackupRuns.failedSinceLastDaily', () => {
  it('Scenario: failed runs since the last good daily (a FAILED kind 4 is not counted)', async () => {
    const run = (kind: 1 | 2 | 4, status: 2 | 3, at: string) =>
      insertBackupRun(s.prisma, {
        kind,
        status,
        startedAt: at,
        finishedAt: new Date(new Date(at).getTime() + 60_000).toISOString(),
      });
    await run(1, 2, '2026-10-03T03:00:03+06:30');
    await run(2, 3, '2026-10-04T03:02:12+06:30');
    await run(1, 3, '2026-10-05T03:00:04+06:30');
    await run(4, 3, '2026-10-05T09:00:00+06:30');
    const runs = s.app.get(BackupRuns);
    const count = await s.app.get(TransactionRunner).run((tx) => runs.failedSinceLastDaily(tx));
    expect(count).toBe(2);
  });

  it('Scenario: with no good daily every failed run of kind 1 – 3 counts', async () => {
    await insertBackupRun(s.prisma, {
      kind: 2,
      status: 3,
      startedAt: '2026-10-04T03:00:00+06:30',
      finishedAt: '2026-10-04T03:01:00+06:30',
    });
    expect(await s.app.get(BackupRuns).failedSinceLastDaily()).toBe(1);
  });
});

describe('add-backup-restore · GET /v1/backups/{id}', () => {
  const one = (id: string) => s.http.get(`${LIST}/${id}`).set('Cookie', cookie);

  it('Scenario: a daily run', async () => {
    const id = await insertBackupRun(s.prisma, {
      kind: 1,
      status: 2,
      startedAt: '2026-10-05T03:00:04+06:30',
      finishedAt: '2026-10-05T03:02:14+06:30',
      sizeBytes: 52_428_800,
      location: 'daily/2026-10-05.dump',
    });
    const res = await one(id);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      id,
      kind: 1,
      status: 2,
      started_at: '2026-10-05T03:00:04+06:30',
      finished_at: '2026-10-05T03:02:14+06:30',
      size_bytes: 52_428_800,
      location: 'daily/2026-10-05.dump',
      checksum: null,
      error_message: null,
      performed_by: null,
      reason: null,
      notified_at: null,
      restorable: true,
      restorable_reason: null,
    });
  });

  it('Scenario: a restore run shows who and why', async () => {
    const id = await insertBackupRun(s.prisma, {
      kind: 4,
      status: 1,
      startedAt: '2026-10-05T09:50:00+06:30',
      reason: 'Disk error on the server',
      performedBy: FIXTURE_IDS.users.E001,
    });
    const res = await one(id);
    expect(res.body).toMatchObject({
      performed_by: { user_id: FIXTURE_IDS.users.E001, display_name: expect.any(String) },
      reason: 'Disk error on the server',
      restorable: false,
      restorable_reason: 'kind',
    });
    expect(res.body.performed_by.display_name).not.toBe('');
  });

  it('Scenario: restorable and its reason at the 30-day edge and for a failed run', async () => {
    const edge = await insertBackupRun(s.prisma, {
      kind: 1,
      status: 2,
      startedAt: '2026-09-05T10:00:00+06:30',
      finishedAt: '2026-09-05T10:02:00+06:30',
    });
    const failed = await insertBackupRun(s.prisma, {
      kind: 1,
      status: 3,
      startedAt: '2026-10-05T03:00:04+06:30',
      finishedAt: '2026-10-05T03:00:30+06:30',
    });
    expect((await one(edge)).body).toMatchObject({
      restorable: false,
      restorable_reason: 'retention_expired',
    });
    expect((await one(failed)).body).toMatchObject({
      restorable: false,
      restorable_reason: 'not_success',
    });
  });

  it('Scenario: an unknown id is 404 not_found and a malformed one is 400', async () => {
    const missing = await one('01900000-0000-7000-8000-000000000000');
    expect([missing.status, missing.body.code]).toStrictEqual([404, 'not_found']);
    expect((await one('not-a-uuid')).status).toBe(400);
  });
});
