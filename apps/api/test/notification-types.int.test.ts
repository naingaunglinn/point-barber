import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { NotificationCatalogue } from '../src/modules/platform/notifications/notification-catalogue.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-notifications-inbox tasks 7.2, 7.5 and 7.6 — P8.NTT.01 / 02: two permission codes open the notification
// types, the list is read by any holder, the switch needs `notification.update` at company scope, a mandatory
// type is never turned off, a stale page is a 409 and each committed change leaves one audit row.
// Monday 05/Oct/2026 (fixed clock).
const row = (code: string, category: number, over: Record<string, unknown> = {}) => ({
  code,
  category,
  mandatory: false,
  recipient_rule: 3,
  template_key: `notification.${code}`,
  link_pattern: null,
  toast: false,
  emitted_by: 'integration test',
  ...over,
});
const mmt = (local: string) => new Date(`2026-10-05T${local}+06:30`);

let t: SeededApp;
let clock: FixedClock;
let kyawZin: { cookie: string };
let hnin: { cookie: string };
let aung: { cookie: string };

beforeAll(async () => {
  clock = new FixedClock(mmt('10:00:00'));
  t = await startSeededApp({ clock });
  t.app.get(NotificationCatalogue).use([
    row('login.new_device', 6, { mandatory: true, emitted_by: 'Part 1 · D-AUTH-05' }),
    row('job.failed', 6, {
      mandatory: true,
      recipient_rule: 1,
      related_code: 'settings.update',
      emitted_by: 'Part 1 · ADR-002',
    }),
    row('booking.new', 1, { emitted_by: 'Part 3 · P3.BKG.02' }),
  ]);
  await t.app.get(TransactionRunner).run((tx) => t.app.get(NotificationTypesSync).run(tx));
  [kyawZin, hnin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E004')]);
});
afterAll(async () => {
  await t.close();
});

const list = (who: { cookie: string }, query = '') =>
  t.http.get(`/api/v1/notification-types${query}`).set('Cookie', who.cookie);
const patch = (who: { cookie: string }, code: string, body: object) =>
  t.http.patch(`/api/v1/notification-types/${code}`).set('Cookie', who.cookie).send(body);
const codes = (items: { code: string }[]) => items.map((item) => item.code);
const typeOf = (code: string) => t.prisma.notification_types.findFirstOrThrow({ where: { code } });
const audits = (action: string) =>
  t.prisma.audit_events.findMany({ where: { action }, orderBy: { occurred_at: 'asc' } });

describe('add-notifications-inbox · Two permission codes open the notification types', () => {
  it('Scenario: After the deploy — U Kyaw Zin holds both at company scope; Ma Hnin and Ko Aung neither', async () => {
    const held = async (employeeId: string) =>
      (
        await t.prisma.employee_roles.findMany({
          where: { employee_id: employeeId, revoked_at: null },
          select: {
            scope_type: true,
            roles: {
              select: { role_permissions: { select: { permissions: { select: { code: true } } } } },
            },
          },
        })
      ).flatMap((assignment) =>
        assignment.roles.role_permissions
          .map((link) => link.permissions.code)
          .filter((code) => code.startsWith('notification.'))
          .map((code) => `${code}:${String(assignment.scope_type)}`),
      );
    expect((await held(FIXTURE_IDS.employees.E001)).sort()).toStrictEqual([
      `notification.update:${ScopeType.COMPANY}`,
      `notification.view:${ScopeType.COMPANY}`,
    ]);
    expect(await held(FIXTURE_IDS.employees.E002)).toStrictEqual([]);
    expect(await held(FIXTURE_IDS.employees.E004)).toStrictEqual([]);
  });
});

describe('add-notifications-inbox · P8.NTT.01 · The notification types are listed for holders of any notification.* code', () => {
  it('Scenario: The admin lists the types — 3 items by category, then code, with the members', async () => {
    const res = await list(kyawZin);
    expect(res.status).toBe(200);
    expect(codes(res.body.items)).toStrictEqual(['booking.new', 'job.failed', 'login.new_device']);
    const job = res.body.items[1];
    expect(job).toMatchObject({
      code: 'job.failed',
      category: 6,
      is_mandatory: true,
      enabled: true,
      default_recipient_rule: 1,
      related_code: 'settings.update',
      emitted_by: 'Part 1 · ADR-002',
    });
    expect(Object.keys(job).sort()).toStrictEqual(
      [
        'category',
        'code',
        'default_recipient_rule',
        'emitted_by',
        'enabled',
        'is_mandatory',
        'related_code',
        'updated_at',
      ].sort(),
    );
  });

  it('Scenario: Filtered by category', async () => {
    const res = await list(kyawZin, '?category=1');
    expect(codes(res.body.items)).toStrictEqual(['booking.new']);
  });

  it('Scenario: No code — Ko Aung is refused with context.required notification.view; signed out is 401', async () => {
    const res = await list(aung);
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect(res.body.context).toMatchObject({ required: 'notification.view' });
    const out = await t.http.get('/api/v1/notification-types');
    expect([out.status, out.body.code]).toStrictEqual([401, 'unauthenticated']);
  });

  it('Scenario: A branch-scope holder reads the same 3 items', async () => {
    await assignRole(t.prisma, {
      name: 'Types viewer',
      employeeId: FIXTURE_IDS.employees.E002,
      codes: ['notification.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [FIXTURE_IDS.branches.B3],
    });
    const res = await list(hnin);
    expect(res.status).toBe(200);
    expect(codes(res.body.items)).toStrictEqual(['booking.new', 'job.failed', 'login.new_device']);
  });

  it('Scenario: An archived type is not listed', async () => {
    await t.prisma.notification_types.updateMany({
      where: { code: 'booking.new' },
      data: { archived_at: mmt('09:00:00') },
    });
    expect(codes((await list(kyawZin)).body.items)).toStrictEqual([
      'job.failed',
      'login.new_device',
    ]);
    await t.prisma.notification_types.updateMany({
      where: { code: 'booking.new' },
      data: { archived_at: null },
    });
  });
});

describe('add-notifications-inbox · P8.NTT.02 · A non-mandatory type is switched on and off for the whole company', () => {
  it('Scenario: The admin turns booking.new off and on — two audit rows with branch_id NULL', async () => {
    const off = await patch(kyawZin, 'booking.new', { enabled: false });
    expect([off.status, off.body.enabled]).toStrictEqual([200, false]);
    clock.set(mmt('10:05:00'));
    const on = await patch(kyawZin, 'booking.new', { enabled: true });
    expect([on.status, on.body.enabled]).toStrictEqual([200, true]);
    expect(new Date(on.body.updated_at)).toStrictEqual(mmt('10:05:00'));
    const [disabled] = await audits('notification_type.disable');
    const [enabled] = await audits('notification_type.enable');
    expect([disabled?.branch_id, enabled?.branch_id]).toStrictEqual([null, null]);
    expect(disabled?.actor_user_id).toBe(FIXTURE_IDS.users.E001);
    expect(enabled?.actor_user_id).toBe(FIXTURE_IDS.users.E001);
  });

  it('Scenario: The same value again — 200, updated_at unchanged, no audit row', async () => {
    const before = await typeOf('booking.new');
    const count = (await audits('notification_type.enable')).length;
    clock.set(mmt('10:30:00'));
    const res = await patch(kyawZin, 'booking.new', { enabled: true });
    expect([res.status, res.body.enabled]).toStrictEqual([200, true]);
    expect(new Date(res.body.updated_at)).toStrictEqual(before.updated_at);
    expect((await typeOf('booking.new')).updated_at).toStrictEqual(before.updated_at);
    expect((await audits('notification_type.enable')).length).toBe(count);
  });

  it('Scenario: Stale page — expected_updated_at older than the stored value is 409 conflict and the type stays', async () => {
    const first = await typeOf('booking.new');
    const t1 = first.updated_at.toISOString();
    clock.set(mmt('11:00:00'));
    expect((await patch(kyawZin, 'booking.new', { enabled: false })).status).toBe(200);
    const stale = await patch(kyawZin, 'booking.new', { enabled: true, expected_updated_at: t1 });
    expect([stale.status, stale.body.code]).toStrictEqual([409, 'conflict']);
    expect((await typeOf('booking.new')).enabled).toBe(false);
    const current = (await typeOf('booking.new')).updated_at.toISOString();
    const fresh = await patch(kyawZin, 'booking.new', {
      enabled: true,
      expected_updated_at: current,
    });
    expect(fresh.status).toBe(200);
  });

  it('Scenario: Unknown and archived codes — both 404', async () => {
    expect((await patch(kyawZin, 'no.such_code', { enabled: false })).body.code).toBe('not_found');
    await t.prisma.notification_types.updateMany({
      where: { code: 'booking.new' },
      data: { archived_at: mmt('09:00:00') },
    });
    const res = await patch(kyawZin, 'booking.new', { enabled: false });
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    await t.prisma.notification_types.updateMany({
      where: { code: 'booking.new' },
      data: { archived_at: null },
    });
  });

  it('Scenario: Who may change a type — Ma Hnin 403 forbidden, then with a branch-scope editor role company_scope_required', async () => {
    const before = await typeOf('booking.new');
    // She holds `notification.view` at B3 from the test above, which is not `notification.update`.
    const first = await patch(hnin, 'booking.new', { enabled: false });
    expect([first.status, first.body.code]).toStrictEqual([403, 'forbidden']);
    expect(first.body.context).toMatchObject({ required: 'notification.update' });
    await assignRole(t.prisma, {
      name: 'Types editor',
      employeeId: FIXTURE_IDS.employees.E002,
      codes: ['notification.update'],
      scope: ScopeType.BRANCHES,
      branchIds: [FIXTURE_IDS.branches.B3],
    });
    const second = await patch(hnin, 'booking.new', { enabled: false });
    expect([second.status, second.body.code]).toStrictEqual([403, 'company_scope_required']);
    expect((await typeOf('booking.new')).enabled).toBe(before.enabled);
  });

  it('a body without `enabled` is 400 validation', async () => {
    const res = await patch(kyawZin, 'booking.new', {});
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
  });
});

describe('add-notifications-inbox · A mandatory type cannot be turned off', () => {
  it('Scenario: job.failed stays on — 409 notification_mandatory, enabled still true, no audit row', async () => {
    const before = (await audits('notification_type.disable')).length;
    const res = await patch(kyawZin, 'job.failed', { enabled: false });
    expect([res.status, res.body.code]).toStrictEqual([409, 'notification_mandatory']);
    expect((await typeOf('job.failed')).enabled).toBe(true);
    expect((await audits('notification_type.disable')).length).toBe(before);
  });

  it('turning a mandatory type on again is the same value: 200', async () => {
    const res = await patch(kyawZin, 'login.new_device', { enabled: true });
    expect([res.status, res.body.enabled]).toStrictEqual([200, true]);
  });

  it('Scenario: The database says the same — notification_types_mandatory_chk refuses enabled = false', async () => {
    await expect(
      t.prisma.notification_types.updateMany({
        where: { code: 'job.failed' },
        data: { enabled: false },
      }),
    ).rejects.toThrow(/notification_types_mandatory_chk/);
  });
});
