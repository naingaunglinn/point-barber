import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { NotificationCatalogue } from '../src/modules/platform/notifications/notification-catalogue.js';
import {
  InvalidEmit,
  NotificationsInTransaction,
  UnknownNotificationType,
} from '../src/modules/platform/notifications/notification-errors.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import { Notifications } from '../src/modules/platform/notifications/notifications.js';
import { NotificationsRepository } from '../src/modules/platform/repositories/notifications.repository.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-notifications-inbox tasks 3.1 – 4.5 — spec "Emit writes one row per eligible recipient", the four
// recipient rules, "A disabled type creates no row", "An emit with an occurrence key is idempotent",
// "Emit runs after the commit, is atomic …", "Emitting an unknown code … fails loudly" and "A row stores
// a template key and parameters, never text". Monday 05/Oct/2026, 10:00 AM MMT. Test types replace the
// catalogue file with `use(rows)`; the sync step then writes their notification_types rows.
const U = FIXTURE_IDS.users;
const B = FIXTURE_IDS.branches;
const row = (code: string, rest: Record<string, unknown>) => ({
  code,
  category: 1,
  mandatory: false,
  template_key: `notification.${code}`,
  link_pattern: null,
  toast: false,
  emitted_by: 'integration test',
  ...rest,
});
const TYPES = [
  row('job.failed', {
    category: 6,
    mandatory: true,
    recipient_rule: 1,
    related_code: 'settings.update',
  }),
  row('leave.requested', {
    category: 2,
    recipient_rule: 2,
    related_code: 'discount.approve',
    link_pattern: '/leave/{leave_id}',
  }),
  row('booking.new', { recipient_rule: 3, toast: true }),
  row('booking.linked', { recipient_rule: 3, link_pattern: '/bookings/{id}' }),
  row('stock.transfer_sent', { category: 4, recipient_rule: 4 }),
  row('login.new_device', { category: 6, recipient_rule: 3, exclude_actor: false }),
  row('account.deactivated', { category: 6, recipient_rule: 3 }),
];
const BOOKING = '0199a3f2-7c1e-7b3a-9d4e-0000000000b1';

let t: SeededApp;
let notifications: Notifications;
const events: { name: string; rooms?: readonly string[]; payload: Record<string, unknown> }[] = [];

const countFor = (userId: string, code?: string) =>
  t.prisma.notifications.count({
    where: { user_id: userId, ...(code === undefined ? {} : { notification_types: { code } }) },
  });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  notifications = t.app.get(Notifications);
  t.app.get(NotificationCatalogue).use(TYPES);
  await t.app.get(TransactionRunner).run((tx) => t.app.get(NotificationTypesSync).run(tx));
  t.app.get(DomainEvents).on('notification.created', (event) => {
    events.push({ name: event.name, rooms: event.rooms, payload: { ...event.payload } });
  });
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  events.length = 0;
  vi.restoreAllMocks();
  // hard-delete: CG-TEST-09 — each scenario starts with no notification rows
  await t.prisma.notifications.deleteMany();
  await t.prisma.notification_types.updateMany({ data: { enabled: true } });
});

describe('add-notifications-inbox · emit · recipients who can sign in', () => {
  it('Scenario: Who can receive — Thida (INVITED) yes, Naing (DISABLED) no', async () => {
    const result = await notifications.emit('booking.new', {
      entity_id: BOOKING,
      payload: {},
      recipients: [U.E004, U.E008, U.E009],
    });
    expect(result.created).toBe(2);
    expect(await countFor(U.E004)).toBe(1);
    expect(await countFor(U.E008)).toBe(1);
    expect(await countFor(U.E009)).toBe(0);
  });

  it('Scenario: The actor is left out, kept where the type says so', async () => {
    const input = { payload: {}, recipients: [U.E004, U.E002], actor_user_id: U.E002 };
    expect((await notifications.emit('booking.new', input)).created).toBe(1);
    expect(await countFor(U.E002)).toBe(0);
    const own = await notifications.emit('login.new_device', {
      payload: {},
      recipients: [U.E004],
      actor_user_id: U.E004,
    });
    expect(own.created).toBe(1);
  });

  it('Scenario: The deactivated user still gets the record; a repeated id counts once', async () => {
    const result = await notifications.emit('account.deactivated', {
      payload: {},
      recipients: [U.E009, U.E001, U.E001],
    });
    expect(result.created).toBe(2);
    expect(await countFor(U.E009)).toBe(1);
  });
});

describe('add-notifications-inbox · emit · the four recipient rules', () => {
  it('Rule 1: the company-scope holder of the related code, not a branch-scope one', async () => {
    await assignRole(t.prisma, {
      name: 'Settings B3',
      employeeId: FIXTURE_IDS.employees.E002,
      codes: ['settings.update'],
      scope: ScopeType.BRANCHES,
      branchIds: [B.B3],
    });
    const result = await notifications.emit('job.failed', { payload: { job_name: 'x' } });
    expect(result.recipient_user_ids).toStrictEqual([U.E001]);
    const stored = await t.prisma.notifications.findFirstOrThrow({ where: { user_id: U.E001 } });
    expect(stored.link_path).toBeNull();
  });

  it('Rule 2: branch holders and company holders assigned to the branch that day', async () => {
    await assignRole(t.prisma, {
      name: 'Approver B3',
      employeeId: FIXTURE_IDS.employees.E002,
      codes: ['discount.approve'],
      scope: ScopeType.BRANCHES,
      branchIds: [B.B3],
    });
    await assignRole(t.prisma, {
      name: 'Approver B1',
      employeeId: FIXTURE_IDS.employees.E003,
      codes: ['discount.approve'],
      scope: ScopeType.BRANCHES,
      branchIds: [B.B1],
    });
    const input = { branch_id: B.B3, payload: {}, link_params: { leave_id: 'L1' } };
    const result = await notifications.emit('leave.requested', input);
    expect(new Set(result.recipient_user_ids)).toStrictEqual(new Set([U.E002, U.E001]));
    const managers = await t.app.get(TransactionRunner).run((tx) =>
      notifications.branchManagers(tx, {
        related_code: 'discount.approve',
        branch_id: B.B3,
        on_date: '2026-10-05',
      }),
    );
    expect(new Set(managers)).toStrictEqual(new Set([U.E002, U.E001]));
  });

  it('Rule 3: none named creates nothing; Rule 4: the staff of B3, or the named receiver', async () => {
    expect((await notifications.emit('booking.new', { payload: {} })).created).toBe(0);
    const all = await notifications.emit('stock.transfer_sent', { branch_id: B.B3, payload: {} });
    expect(new Set(all.recipient_user_ids)).toStrictEqual(
      new Set([U.E001, U.E002, U.E004, U.E005, U.E008]),
    );
    const named = await notifications.emit('stock.transfer_sent', {
      branch_id: B.B3,
      payload: {},
      recipients: [U.E005],
    });
    expect(named.recipient_user_ids).toStrictEqual([U.E005]);
  });
});

describe('add-notifications-inbox · emit · the stored row and the event', () => {
  it('stores a key, parameters and the link, never text; announces one event per user', async () => {
    await notifications.emit('booking.linked', {
      branch_id: B.B3,
      entity_type: 'bookings',
      entity_id: BOOKING,
      payload: { customer_name: 'Ma Su' },
      recipients: [U.E004],
    });
    const stored = await t.prisma.notifications.findFirstOrThrow({ where: { user_id: U.E004 } });
    expect(stored).toMatchObject({
      template_key: 'notification.booking.linked',
      link_path: `/bookings/${BOOKING}`,
      entity_type: 'bookings',
      branch_id: B.B3,
      payload: { customer_name: 'Ma Su' },
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.rooms).toStrictEqual([`user:${U.E004}`]);
    expect(events[0]?.payload).toMatchObject({ unread_count: 1, toast: false, category: 1 });
    expect(Object.keys(events[0]?.payload ?? {})).not.toContain('payload');
  });

  it('a second row for the same user raises unread_count to 2', async () => {
    const input = { payload: {}, recipients: [U.E004] };
    await notifications.emit('booking.new', input);
    await notifications.emit('booking.new', input);
    expect(events.map((event) => event.payload.unread_count)).toStrictEqual([1, 2]);
  });

  it('creates no row and no event when one insert fails', async () => {
    vi.spyOn(t.app.get(NotificationsRepository), 'insertMany').mockRejectedValueOnce(
      new Error('fault injection'),
    );
    const input = { branch_id: B.B3, payload: {} };
    await expect(notifications.emit('stock.transfer_sent', input)).rejects.toThrow('fault');
    expect(await t.prisma.notifications.count()).toBe(0);
    expect(events).toHaveLength(0);
  });
});

describe('add-notifications-inbox · emit · disabled, occurrence and loud failures', () => {
  it('a disabled type creates no row and no event', async () => {
    await t.prisma.notification_types.updateMany({
      where: { code: 'booking.new' },
      data: { enabled: false },
    });
    const result = await notifications.emit('booking.new', { payload: {}, recipients: [U.E004] });
    expect(result).toStrictEqual({ created: 0, recipient_user_ids: [] });
    expect(events).toHaveLength(0);
  });

  it('an occurrence is idempotent per recipient; another occurrence and none count', async () => {
    const base = { payload: { job_id: 'a1' }, recipients: [U.E004] };
    expect(
      (await notifications.emit('booking.new', { ...base, occurrence: 'job:a1' })).created,
    ).toBe(1);
    expect(
      (await notifications.emit('booking.new', { ...base, occurrence: 'job:a1' })).created,
    ).toBe(0);
    expect(
      (await notifications.emit('booking.new', { ...base, occurrence: 'job:a2' })).created,
    ).toBe(1);
    expect((await notifications.emit('booking.new', base)).created).toBe(1);
    expect((await notifications.emit('booking.new', base)).created).toBe(1);
    expect(await countFor(U.E004, 'booking.new')).toBe(4);
    const kept = await t.prisma.notifications.findFirstOrThrow({
      where: { payload: { path: ['occurrence'], equals: 'job:a1' } },
    });
    expect(kept.user_id).toBe(U.E004);
  });

  it('two concurrent emits with the same occurrence insert one row', async () => {
    const input = { payload: {}, recipients: [U.E004], occurrence: 'session:S1' };
    const results = await Promise.all([
      notifications.emit('login.new_device', input),
      notifications.emit('login.new_device', input),
    ]);
    expect(results.map((result) => result.created).sort()).toStrictEqual([0, 1]);
  });

  it('refuses an occurrence of 121 characters and accepts 120', async () => {
    const base = { payload: {}, recipients: [U.E004] };
    expect(
      (await notifications.emit('booking.new', { ...base, occurrence: 'x'.repeat(120) })).created,
    ).toBe(1);
    await expect(
      notifications.emit('booking.new', { ...base, occurrence: 'x'.repeat(121) }),
    ).rejects.toBeInstanceOf(InvalidEmit);
  });

  it('throws UnknownNotificationType, InvalidEmit and NotificationsInTransaction', async () => {
    await expect(notifications.emit('booking.neww', { payload: {} })).rejects.toBeInstanceOf(
      UnknownNotificationType,
    );
    await expect(
      notifications.emit('leave.requested', { branch_id: B.B3, payload: {}, link_params: {} }),
    ).rejects.toThrow('leave_id');
    await expect(
      notifications.emit('booking.new', { payload: [] as never, recipients: [U.E004] }),
    ).rejects.toBeInstanceOf(InvalidEmit);
    await expect(
      t.app
        .get(TransactionRunner)
        .run(() => notifications.emit('booking.new', { payload: {}, recipients: [U.E004] })),
    ).rejects.toBeInstanceOf(NotificationsInTransaction);
    expect(await t.prisma.notifications.count()).toBe(0);
  });
});
