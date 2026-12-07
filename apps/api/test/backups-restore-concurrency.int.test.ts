import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { BackupRunsRepository } from '../src/modules/platform/repositories/backup-runs.repository.js';
import { RESTORE_LOCK_KEY } from '../src/modules/platform/repositories/restore-lock.js';
import { insertBackupRun } from './builders/backups.js';
import { answerAfterLockHeld } from './helpers/advisory-lock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-backup-restore tasks 2.9 (rollback) and 2.11 (concurrency) — "Only one restore can be pending, also under
// concurrency" (P8-RULE-10 · P8-RULE-19 · CG-DB-06 · CG-DB-08) and "A rolled-back authorisation leaves
// maintenance as it was". 05/Oct/2026 10:15 AM. Two Admin sessions: U Kyaw Zin (E001) twice, on two sources.
const NOW = new Date('2026-10-05T10:15:00+06:30');
let s: SeededApp;
let cookie: string;
let sources: [string, string];

beforeAll(async () => {
  s = await seededApp(NOW);
  cookie = (await s.signIn('E001')).cookie;
  const make = (date: string) =>
    insertBackupRun(s.prisma, {
      kind: 1,
      status: 2,
      startedAt: `${date}T03:00:10+06:30`,
      finishedAt: `${date}T03:02:10+06:30`,
      location: `daily/${date}.dump`,
    });
  sources = [await make('2026-10-03'), await make('2026-10-04')];
});
afterEach(async () => {
  vi.restoreAllMocks();
  await s.prisma.backup_runs.updateMany({
    where: { kind: 4, status: 1 },
    data: { status: 3, finished_at: NOW, error_message: 'test clean-up' },
  });
  await storeSetting(s, 'system.maintenance', { enabled: false });
});
afterAll(() => s.close());

const restore = (id: string, date: string) =>
  s.http
    .post(`/api/v1/backups/${id}/restore`)
    .set('Cookie', cookie)
    .send({ reason: 'Disk error', confirm_backup_date: date });
const restoreRuns = () => s.prisma.backup_runs.count({ where: { kind: 4 } });

describe('Scenario: two at the same moment (task 2.11)', () => {
  it('exactly one answers 202 and the other 409 restore_pending; one run, one authorise audit row', async () => {
    const before = await restoreRuns();
    const [a, b] = await Promise.all([
      restore(sources[0], '2026-10-03'),
      restore(sources[1], '2026-10-04'),
    ]);
    expect([a.status, b.status].sort()).toStrictEqual([202, 409]);
    const refused = a.status === 409 ? a : b;
    expect(refused.body.code).toBe('restore_pending');
    expect(await restoreRuns()).toBe(before + 1);
    const ok = a.status === 202 ? a : b;
    expect(
      await s.prisma.audit_events.count({
        where: { action: 'backup.restore_authorize', entity_id: ok.body.restore_run.id },
      }),
    ).toBe(1);
    expect(
      await s.prisma.audit_events.count({ where: { request_id: refused.headers['x-request-id'] } }),
    ).toBe(0);
  });

  it('the authorisation and the cancel wait on the lock backup:restore', async () => {
    const first = await answerAfterLockHeld(s.prisma, RESTORE_LOCK_KEY, () =>
      restore(sources[0], '2026-10-03'),
    );
    expect(first.status).toBe(202);
    const cancelled = await answerAfterLockHeld(s.prisma, RESTORE_LOCK_KEY, () =>
      s.http
        .post(`/api/v1/backups/${first.body.restore_run.id}/cancel`)
        .set('Cookie', cookie)
        .send({ reason: 'Wrong backup chosen' }),
    );
    expect(cancelled.status).toBe(200);
  });
});

describe('Scenario: a cancel of a RUNNING restore keeps maintenance on (task 2.11)', () => {
  it('a RUNNING restore started by the script is cancelled FAILED, maintenance still true', async () => {
    const first = await restore(sources[0], '2026-10-03');
    const res = await s.http
      .post(`/api/v1/backups/${first.body.restore_run.id}/cancel`)
      .set('Cookie', cookie)
      .send({ reason: 'Wrong backup chosen' });
    expect([res.status, res.body.status]).toStrictEqual([200, 3]);
    expect((await s.http.get('/api/v1/system/status')).body.maintenance).toBe(true);
  });
});

describe('Scenario: a rolled-back authorisation leaves maintenance as it was (task 2.9)', () => {
  it('maintenance is off again and no run exists when the insert fails', async () => {
    const before = await restoreRuns();
    vi.spyOn(s.app.get(BackupRunsRepository), 'insert').mockRejectedValueOnce(new Error('boom'));
    const res = await restore(sources[0], '2026-10-03');
    expect(res.status).toBe(500);
    expect((await s.http.get('/api/v1/system/status')).body.maintenance).toBe(false);
    expect(await restoreRuns()).toBe(before);
  });
});
