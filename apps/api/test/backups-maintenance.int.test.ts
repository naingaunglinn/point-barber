import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { grantBackupRestorer, grantBackupViewer, insertBackupRun } from './builders/backups.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-backup-restore task 2.12 — the MODIFIED requirement of specs/settings (API-AUTH-06 · P8-RULE-10 ·
// add-settings-store D9): during maintenance a company-scope holder of backup.restore passes the four backup
// routes only; a Backup viewer and a B1-scope restorer are held back (503); /me and /settings stay 503 for the
// restorer; the Admin (settings.update) is unchanged. 05/Oct/2026 10:15 AM, maintenance on.
const NOW = new Date('2026-10-05T10:15:00+06:30');
let s: SeededApp;
let daily: string;
let restoreRun: string;
const assignments: string[] = [];

beforeAll(async () => {
  s = await seededApp(NOW);
  daily = await insertBackupRun(s.prisma, {
    kind: 1,
    status: 2,
    startedAt: '2026-10-03T03:00:12+06:30',
    finishedAt: '2026-10-03T03:02:14+06:30',
    location: 'daily/2026-10-03.dump',
  });
  restoreRun = await insertBackupRun(s.prisma, {
    kind: 4,
    status: 1,
    startedAt: '2026-10-05T10:00:00+06:30',
  });
  await storeSetting(s, 'system.maintenance', {
    enabled: true,
    until: null,
    message_mm: null,
    message_en: 'Restoring data — back soon',
  });
});
afterEach(async () => {
  await s.prisma.employee_roles.updateMany({
    where: { id: { in: assignments.splice(0) } },
    data: { revoked_at: NOW },
  });
});
afterAll(() => s.close());

const call = async (who: 'E001' | 'E003', method: 'get' | 'post', path: string, body?: object) => {
  const { cookie } = await s.signIn(who);
  return s.http[method](`/api/v1${path}`).set('Cookie', cookie).send(body);
};

describe('Scenario: the restorer reads and cancels during maintenance', () => {
  it('a company-scope backup.restore holder passes the list, one run and the cancel; /me and /settings are 503', async () => {
    assignments.push((await grantBackupRestorer(s.prisma)).assignmentId);
    expect((await call('E003', 'get', '/backups')).status).toBe(200);
    expect((await call('E003', 'get', `/backups/${daily}`)).status).toBe(200);
    for (const path of ['/me', '/settings']) {
      const res = await call('E003', 'get', path);
      expect([res.status, res.body.code]).toStrictEqual([503, 'maintenance']);
    }
    const cancel = await call('E003', 'post', `/backups/${restoreRun}/cancel`, {
      reason: 'Wrong backup chosen',
    });
    expect(cancel.status).toBe(200);
  });

  it('a Backup viewer (company) and a backup.restore holder at B1 are held back with 503', async () => {
    assignments.push((await grantBackupViewer(s.prisma)).assignmentId);
    expect((await call('E003', 'get', '/backups')).body.code).toBe('maintenance');
    await s.prisma.employee_roles.updateMany({
      where: { id: { in: assignments.splice(0) } },
      data: { revoked_at: NOW },
    });
    assignments.push((await grantBackupRestorer(s.prisma, 'B1')).assignmentId);
    const res = await call('E003', 'get', '/backups');
    expect([res.status, res.body.code]).toStrictEqual([503, 'maintenance']);
  });

  it('the Admin (settings.update) is unchanged: /me answers 200', async () => {
    expect((await call('E001', 'get', '/me')).status).toBe(200);
  });
});
