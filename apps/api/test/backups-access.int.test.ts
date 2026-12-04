import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { grantBackupRestorer, grantBackupViewer, insertBackupRun } from './builders/backups.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-backup-restore task 2.2 — "The codes backup.view and backup.restore exist…" (P8-RULE-01 · API-PERM-03
// v1.4): the reads of P8.BAK.01 / 02 need `backup.view` or `backup.restore` through a company-scope
// assignment. Ma Hnin holds neither (403 `forbidden`, `context.required` `backup.view`); Ko Zaw holds a test
// role at company or at B1 scope.
let s: SeededApp;
let runId: string;
const assignments: string[] = [];

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  runId = await insertBackupRun(s.prisma, {
    kind: 1,
    status: 2,
    startedAt: '2026-10-05T03:00:04+06:30',
    finishedAt: '2026-10-05T03:02:14+06:30',
  });
});
afterEach(async () => {
  // Revoke the test role of the scenario so the next one starts without it (an assignment, not a table row).
  await s.prisma.employee_roles.updateMany({
    where: { id: { in: assignments.splice(0) } },
    data: { revoked_at: new Date('2026-10-05T10:00:00+06:30') },
  });
});
afterAll(() => s.close());

const read = async (person: 'E001' | 'E002' | 'E003', path = '/api/v1/backups') => {
  const { cookie } = await s.signIn(person);
  return s.http.get(path).set('Cookie', cookie);
};

describe('add-backup-restore · access to the backup reads', () => {
  it.each(['list', 'one run'])(
    'Scenario: Ma Hnin is refused naming backup.view (%s)',
    async (what) => {
      const res = await read(
        'E002',
        what === 'list' ? '/api/v1/backups' : `/api/v1/backups/${runId}`,
      );
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'backup.view' } });
    },
  );

  it('Scenario: a Backup viewer at B1 is refused company_scope_required', async () => {
    assignments.push((await grantBackupViewer(s.prisma, 'B1')).assignmentId);
    const res = await read('E003');
    expect([res.status, res.body.code]).toStrictEqual([403, 'company_scope_required']);
    expect((await read('E003', `/api/v1/backups/${runId}`)).status).toBe(403);
  });

  it('Scenario: a branch-scope holder of backup.restore is refused company_scope_required', async () => {
    assignments.push((await grantBackupRestorer(s.prisma, 'B1')).assignmentId);
    const res = await read('E003');
    expect([res.status, res.body.code]).toStrictEqual([403, 'company_scope_required']);
  });

  it('Scenario: a Backup viewer at company scope reads the list and one run', async () => {
    assignments.push((await grantBackupViewer(s.prisma, 'company')).assignmentId);
    expect((await read('E003')).status).toBe(200);
    expect((await read('E003', `/api/v1/backups/${runId}`)).status).toBe(200);
  });

  it('Scenario: a Backup restorer at company scope reads, because backup.view⁺ accepts the restore code', async () => {
    assignments.push((await grantBackupRestorer(s.prisma, 'company')).assignmentId);
    expect((await read('E003')).status).toBe(200);
    expect((await read('E003', `/api/v1/backups/${runId}`)).status).toBe(200);
  });

  it('Scenario: U Kyaw Zin reads; no session is 401', async () => {
    expect((await read('E001')).status).toBe(200);
    const anonymous = await s.http.get('/api/v1/backups');
    expect([anonymous.status, anonymous.body.code]).toStrictEqual([401, 'unauthenticated']);
  });
});
