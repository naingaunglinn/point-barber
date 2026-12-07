import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { grantBackupRestorer, grantBackupViewer, insertBackupRun } from './builders/backups.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-backup-restore tasks 2.8, 2.9, 2.10 and 2.14 (authorise and cancel) — "An Admin authorises a restore…",
// "The authorisation checks the body, the source, the typed date and a pending restore in a fixed order",
// "The authorisation turns maintenance on…", "An Admin cancels a pending restore", "Every run report and every
// authorisation is audited…" (P8.BAK.03 / 04 · P8-RULE-10 · D-DAT-04 · API-ERR-02 · API-ERR-03). 10:15 AM on
// 05/Oct/2026. The source is the DAILY run of 03/Oct started 03:00:12 MMT (2026-10-02T20:30:12Z).
const NOW = new Date('2026-10-05T10:15:00+06:30');
const BODY = { reason: 'Disk error on the server', confirm_backup_date: '2026-10-03' };
const FAR = 'x'.repeat(200);

let s: SeededApp;
let daily: string;
let failedDaily: string;
const assignments: string[] = [];
// Restore runs are never deleted: earlier tests leave them FAILED, so each test reads only the runs it created.
let knownRestoreIds: string[] = [];

beforeAll(async () => {
  s = await seededApp(NOW);
  daily = await insertBackupRun(s.prisma, {
    kind: 1,
    status: 2,
    startedAt: '2026-10-03T03:00:12+06:30',
    finishedAt: '2026-10-03T03:02:14+06:30',
    location: 'daily/2026-10-03.dump',
  });
  failedDaily = await insertBackupRun(s.prisma, {
    kind: 1,
    status: 3,
    startedAt: '2026-10-04T03:00:05+06:30',
    finishedAt: '2026-10-04T03:00:30+06:30',
  });
});
beforeEach(async () => {
  knownRestoreIds = (
    await s.prisma.backup_runs.findMany({ where: { kind: 4 }, select: { id: true } })
  ).map((row) => row.id);
});
afterEach(async () => {
  s.clock?.set(NOW);
  // Close any restore the scenario left pending and switch maintenance off (a state change, no row removed).
  await s.prisma.backup_runs.updateMany({
    where: { kind: 4, status: 1 },
    data: { status: 3, finished_at: NOW, error_message: 'test clean-up' },
  });
  await storeSetting(s, 'system.maintenance', { enabled: false });
  await s.prisma.employee_roles.updateMany({
    where: { id: { in: assignments.splice(0) } },
    data: { revoked_at: NOW },
  });
});
afterAll(() => s.close());

const post = async (
  who: 'E001' | 'E002' | 'E003',
  id: string,
  action: 'restore' | 'cancel',
  body: object,
) => {
  const { cookie } = await s.signIn(who);
  return s.http.post(`/api/v1/backups/${id}/${action}`).set('Cookie', cookie).send(body);
};
const restoreRows = () =>
  s.prisma.backup_runs.findMany({ where: { kind: 4, id: { notIn: knownRestoreIds } } });
const status = async () => (await s.http.get('/api/v1/system/status')).body;
const auditOf = (res: { headers: Record<string, unknown> }) =>
  s.prisma.audit_events.findMany({
    where: { request_id: res.headers['x-request-id'] as string },
    orderBy: { occurred_at: 'asc' },
  });

describe('Scenario: the Admin authorises (P8.BAK.03)', () => {
  it('answers 202 with the restore run, the source run and the runbook, and turns maintenance on', async () => {
    const res = await post('E001', daily, 'restore', BODY);
    expect(res.status).toBe(202);
    expect(res.body.runbook).toBe('RB-RESTORE');
    expect(res.body.source_run.id).toBe(daily);
    expect(res.body.restore_run).toMatchObject({
      kind: 4,
      status: 1,
      started_at: '2026-10-05T10:15:00+06:30',
      reason: 'Disk error on the server',
      location: 'daily/2026-10-03.dump',
    });
    expect(res.body.restore_run.performed_by.user_id).toBe(FIXTURE_IDS.users.E001);
    expect(await status()).toMatchObject({
      maintenance: true,
      message_en: 'Restoring data — back soon',
      message_mm: null,
    });
  });

  it('restores nothing: only the run, the maintenance setting and the audit rows are written', async () => {
    const before = await s.prisma.users.count();
    await post('E001', daily, 'restore', BODY);
    expect(await s.prisma.users.count()).toBe(before);
    expect(await s.prisma.backup_runs.count({ where: { id: daily } })).toBe(1);
    expect(await restoreRows()).toHaveLength(1);
  });

  it.each([
    ['Ma Hnin', 'E002', 'forbidden'],
    ['a Backup viewer at company scope', 'E003', 'forbidden'],
    ['a Backup restorer at B1', 'E003', 'company_scope_required'],
  ] as const)('Scenario: %s is refused with %s and nothing is written', async (name, who, code) => {
    if (name.includes('viewer')) assignments.push((await grantBackupViewer(s.prisma)).assignmentId);
    if (name.includes('restorer')) {
      assignments.push((await grantBackupRestorer(s.prisma, 'B1')).assignmentId);
    }
    const res = await post(who, daily, 'restore', BODY);
    expect([res.status, res.body.code]).toStrictEqual([403, code]);
    if (code === 'forbidden') expect(res.body.context.required).toBe('backup.restore');
    expect(await restoreRows()).toHaveLength(0);
    expect((await status()).maintenance).toBe(false);
    expect(await auditOf(res)).toHaveLength(0);
  });

  it('Scenario: a Backup restorer at company scope may authorise', async () => {
    assignments.push((await grantBackupRestorer(s.prisma)).assignmentId);
    expect((await post('E003', daily, 'restore', BODY)).status).toBe(202);
  });
});

describe('Scenario: the order of the checks (P8.BAK.03)', () => {
  it('a blank reason is 400 reason_required and the source is not read', async () => {
    const res = await post('E001', crypto.randomUUID(), 'restore', { ...BODY, reason: '   ' });
    expect([res.status, res.body.code]).toStrictEqual([400, 'reason_required']);
  });

  it('a malformed date is 400 validation at confirm_backup_date', async () => {
    const res = await post('E001', daily, 'restore', {
      ...BODY,
      confirm_backup_date: '03/10/2026',
    });
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
    expect(res.body.errors[0].field).toBe('confirm_backup_date');
  });

  it('an unknown source is 404 not_found', async () => {
    const res = await post('E001', crypto.randomUUID(), 'restore', BODY);
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });

  it('a FAILED source is 422 backup_not_restorable with context.reason not_success', async () => {
    const res = await post('E001', failedDaily, 'restore', BODY);
    expect([res.status, res.body.code]).toStrictEqual([422, 'backup_not_restorable']);
    expect(res.body.context.reason).toBe('not_success');
    expect(await restoreRows()).toHaveLength(0);
  });

  it('the typed date is the Myanmar date: the UTC date is 422 confirm_mismatch, the MMT date 202', async () => {
    const wrong = await post('E001', daily, 'restore', {
      ...BODY,
      confirm_backup_date: '2026-10-02',
    });
    expect([wrong.status, wrong.body.code]).toStrictEqual([422, 'confirm_mismatch']);
    expect(await restoreRows()).toHaveLength(0);
    expect((await post('E001', daily, 'restore', BODY)).status).toBe(202);
  });

  it('a second authorisation is 409 restore_pending with the run id; with a wrong date it is 422, not 409', async () => {
    const first = await post('E001', daily, 'restore', BODY);
    const again = await post('E001', daily, 'restore', BODY);
    expect([again.status, again.body.code]).toStrictEqual([409, 'restore_pending']);
    expect(again.body.context.run_id).toBe(first.body.restore_run.id);
    const wrong = await post('E001', daily, 'restore', {
      ...BODY,
      confirm_backup_date: '2026-10-04',
    });
    expect([wrong.status, wrong.body.code]).toStrictEqual([422, 'confirm_mismatch']);
    expect(await restoreRows()).toHaveLength(1);
  });
});

describe('Scenario: the maintenance value (P8-RULE-10 · owner BK1 = A)', () => {
  it('takes the messages of the body', async () => {
    await post('E001', daily, 'restore', {
      ...BODY,
      maintenance_message_en: 'Back at 1:00 PM',
      maintenance_message_mm: 'ပြန်လာမယ်',
    });
    expect(await status()).toMatchObject({
      message_en: 'Back at 1:00 PM',
      message_mm: 'ပြန်လာမယ်',
    });
  });

  it('a message of 200 characters is 202, of 201 is 400 validation too_big and writes no run', async () => {
    const over = await post('E001', daily, 'restore', {
      ...BODY,
      maintenance_message_en: `${FAR}y`,
    });
    expect([over.status, over.body.code]).toStrictEqual([400, 'validation']);
    expect(over.body.errors[0]).toMatchObject({ field: 'maintenance_message_en', code: 'too_big' });
    expect(await restoreRows()).toHaveLength(0);
    expect(
      (await post('E001', daily, 'restore', { ...BODY, maintenance_message_en: FAR })).status,
    ).toBe(202);
  });

  it('replaces a maintenance value that was already on and audits both changes', async () => {
    await storeSetting(s, 'system.maintenance', {
      enabled: true,
      until: '2026-10-05T11:00:00+06:30',
      message_mm: null,
      message_en: 'Earlier',
    });
    const res = await post('E001', daily, 'restore', BODY);
    expect(res.status).toBe(202);
    expect(await status()).toMatchObject({
      maintenance: true,
      message_en: 'Restoring data — back soon',
    });
    const actions = (await auditOf(res)).map((row) => row.action);
    expect(actions.sort()).toStrictEqual(['backup.restore_authorize', 'system.maintenance']);
  });
});

describe('Scenario: the audit rows of the authorisation and the cancel (P8-RULE-20)', () => {
  it('writes backup.restore_authorize (source 1, reason, no branch) and system.maintenance', async () => {
    const res = await post('E001', daily, 'restore', BODY);
    const rows = await auditOf(res);
    const authorize = rows.find((row) => row.action === 'backup.restore_authorize');
    expect(authorize).toMatchObject({
      source: 1,
      actor_user_id: FIXTURE_IDS.users.E001,
      entity_type: 'backup_runs',
      entity_id: res.body.restore_run.id,
      reason: 'Disk error on the server',
      branch_id: null,
    });
    expect(rows.map((row) => row.action)).toContain('system.maintenance');
  });

  it('a refused call writes no audit row', async () => {
    const res = await post('E001', failedDaily, 'restore', BODY);
    expect(await auditOf(res)).toHaveLength(0);
  });
});

describe('Scenario: an Admin cancels a pending restore (P8.BAK.04)', () => {
  it('sets FAILED, finished_at now and "cancelled: <reason>", keeps maintenance on and audits it', async () => {
    const first = await post('E001', daily, 'restore', BODY);
    s.clock?.set(new Date('2026-10-05T10:40:00+06:30'));
    const res = await post('E001', first.body.restore_run.id, 'cancel', {
      reason: 'Wrong backup chosen',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 3,
      finished_at: '2026-10-05T10:40:00+06:30',
      error_message: 'cancelled: Wrong backup chosen',
    });
    expect((await status()).maintenance).toBe(true);
    const [row] = await auditOf(res);
    expect(row).toMatchObject({
      action: 'backup.restore_cancel',
      source: 1,
      reason: 'Wrong backup chosen',
    });
  });

  it('after a cancel a new authorisation is 202', async () => {
    const first = await post('E001', daily, 'restore', BODY);
    await post('E001', first.body.restore_run.id, 'cancel', { reason: 'Wrong backup chosen' });
    expect((await post('E001', daily, 'restore', BODY)).status).toBe(202);
  });

  it('a finished restore and a DAILY run are 409 invalid_transition with context.status', async () => {
    const first = await post('E001', daily, 'restore', BODY);
    await post('E001', first.body.restore_run.id, 'cancel', { reason: 'Wrong backup chosen' });
    const done = await post('E001', first.body.restore_run.id, 'cancel', { reason: 'Again' });
    expect([done.status, done.body.code, done.body.context.status]).toStrictEqual([
      409,
      'invalid_transition',
      3,
    ]);
    const notRestore = await post('E001', daily, 'cancel', { reason: 'Not a restore' });
    expect([notRestore.status, notRestore.body.code, notRestore.body.context.status]).toStrictEqual(
      [409, 'invalid_transition', 2],
    );
  });

  it('an empty reason is 400 reason_required; a Backup viewer is 403', async () => {
    const first = await post('E001', daily, 'restore', BODY);
    const blank = await post('E001', first.body.restore_run.id, 'cancel', { reason: '' });
    expect([blank.status, blank.body.code]).toStrictEqual([400, 'reason_required']);
    assignments.push((await grantBackupViewer(s.prisma)).assignmentId);
    // While maintenance is on a backup.view-only caller is stopped by the gate first (API-AUTH-06, P1-RULE-04,
    // tasks 2.12): 503. With maintenance off the access check answers 403.
    expect((await post('E003', first.body.restore_run.id, 'cancel', { reason: 'x' })).status).toBe(
      503,
    );
    await storeSetting(s, 'system.maintenance', { enabled: false });
    expect((await post('E003', first.body.restore_run.id, 'cancel', { reason: 'x' })).status).toBe(
      403,
    );
  });

  it('a cancel races the script: the later report of the script is 409', async () => {
    const first = await post('E001', daily, 'restore', BODY);
    await post('E001', first.body.restore_run.id, 'cancel', { reason: 'Wrong backup chosen' });
    const report = await s.http
      .patch(`/api/v1/internal/backup-runs/${first.body.restore_run.id}`)
      .set('X-Internal-Key', 'o'.repeat(16))
      .send({ status: 2, finished_at: '2026-10-05T10:45:00+06:30' });
    expect([report.status, report.body.code]).toStrictEqual([409, 'invalid_transition']);
  });
});
