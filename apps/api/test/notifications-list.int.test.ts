import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { NotificationCatalogue } from '../src/modules/platform/notifications/notification-catalogue.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import { NotificationsRepository } from '../src/modules/platform/repositories/notifications.repository.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-notifications-inbox tasks 6.1 – 6.5 — P8.NTF.01 / 02: the list is the caller's own rows, newest
// first with ties by id, paged by cursor with take = limit + 1, validated and filtered, and carries the
// exact unread count. Monday 05/Oct/2026, 11:00 AM MMT; rows are written straight into the table.
const U = FIXTURE_IDS.users;
const type = (code: string, category: number) => ({
  code,
  category,
  mandatory: false,
  recipient_rule: 3,
  template_key: `notification.${code}`,
  link_pattern: null,
  toast: false,
  emitted_by: 'integration test',
});

let t: SeededApp;
let aung: { cookie: string };
let min: { cookie: string };
let zaw: { cookie: string };
const typeIds = new Map<string, string>();

const at = (time: string) => new Date(`2026-10-05T${time}+06:30`);
const idN = (n: number) => `0199a3f2-7c1e-7b3a-9d4e-${String(n).padStart(12, '0')}`;
async function add(
  userId: string,
  code: string,
  created: Date,
  extra: { id?: string; read?: boolean; deleted?: boolean } = {},
) {
  await t.prisma.notifications.create({
    data: {
      id: extra.id ?? randomUUID(),
      user_id: userId,
      notification_type_id: typeIds.get(code) ?? '',
      template_key: `notification.${code}`,
      payload: {},
      created_at: created,
      read_at: extra.read === true ? created : null,
      deleted_at: extra.deleted === true ? created : null,
    },
  });
}
const list = (who: { cookie: string }, query = '') =>
  t.http.get(`/api/v1/notifications${query}`).set('Cookie', who.cookie);

beforeAll(async () => {
  t = await startSeededApp({ now: at('11:00:00') });
  t.app
    .get(NotificationCatalogue)
    .use([type('booking.new', 1), type('sale.finished_for_you', 3), type('login.new_device', 6)]);
  await t.app.get(TransactionRunner).run((tx) => t.app.get(NotificationTypesSync).run(tx));
  for (const row of await t.prisma.notification_types.findMany()) typeIds.set(row.code, row.id);
  [aung, min, zaw] = await Promise.all([t.signIn('E004'), t.signIn('E005'), t.signIn('E003')]);
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  vi.restoreAllMocks();
  // hard-delete: CG-TEST-09 — each scenario starts with no notification rows
  await t.prisma.notifications.deleteMany();
});

describe('add-notifications-inbox · P8.NTF.01 · A user lists only their own notifications', () => {
  it('Scenario: Ko Aung sees his three rows, newest first, and none of Ko Min', async () => {
    await add(U.E004, 'login.new_device', new Date('2026-10-04T17:30:00+06:30'));
    await add(U.E004, 'booking.new', at('09:30:00'));
    await add(U.E004, 'sale.finished_for_you', at('10:37:00'));
    await add(U.E005, 'booking.new', at('09:00:00'));
    const res = await list(aung);
    expect(res.status).toBe(200);
    expect(res.body.items.map((item: { type_code: string }) => item.type_code)).toStrictEqual([
      'sale.finished_for_you',
      'booking.new',
      'login.new_device',
    ]);
    expect(res.body).toMatchObject({ next_cursor: null, total: null, unread_count: 3 });
    expect(Object.keys(res.body.items[0]).sort()).toStrictEqual(
      [
        'branch_id',
        'category',
        'created_at',
        'entity_id',
        'entity_type',
        'id',
        'link_path',
        'payload',
        'read_at',
        'template_key',
        'type_code',
      ].sort(),
    );
  });

  it('Scenario: a manager with no row of his own gets an empty list; signed out is 401', async () => {
    await add(U.E004, 'booking.new', at('09:30:00'));
    expect((await list(zaw)).body).toMatchObject({ items: [], next_cursor: null, unread_count: 0 });
    const out = await t.http.get('/api/v1/notifications');
    expect(out.status).toBe(401);
    expect(out.body.code).toBe('unauthenticated');
  });

  it('Scenario: two rows of the same second, the larger id first; a deleted row is left out', async () => {
    await add(U.E004, 'booking.new', at('09:30:00'), { id: idN(1) });
    await add(U.E004, 'booking.new', at('09:30:00'), { id: idN(2) });
    await add(U.E004, 'booking.new', at('09:00:00'), { deleted: true });
    const res = await list(aung);
    expect(res.body.items.map((item: { id: string }) => item.id)).toStrictEqual([idN(2), idN(1)]);
    expect(res.body.unread_count).toBe(2);
  });
});

describe('add-notifications-inbox · P8.NTF.01 · paging, limit and cursor', () => {
  async function fill(count: number) {
    for (let k = 0; k < count; k += 1) {
      const minute = String(k % 60).padStart(2, '0');
      await add(
        U.E004,
        'booking.new',
        at(`${String(8 + Math.floor(k / 60)).padStart(2, '0')}:${minute}:00`),
      );
    }
  }

  it('Scenario: 56 rows in 25 / 25 / 6 and the query asks for 26', async () => {
    await fill(56);
    const page = vi.spyOn(t.app.get(NotificationsRepository), 'page');
    const one = await list(aung);
    expect(page.mock.calls[0]?.[3]).toBe(26);
    const two = await list(aung, `?cursor=${one.body.next_cursor}`);
    const three = await list(aung, `?cursor=${two.body.next_cursor}`);
    expect([one, two, three].map((res) => res.body.items.length)).toStrictEqual([25, 25, 6]);
    expect(three.body.next_cursor).toBeNull();
    const ids = [one, two, three].flatMap((res) =>
      res.body.items.map((item: { id: string }) => item.id),
    );
    expect(new Set(ids).size).toBe(56);
  });

  it('Scenario: exactly two full pages end with a null cursor', async () => {
    await fill(50);
    const one = await list(aung);
    expect((await list(aung, `?cursor=${one.body.next_cursor}`)).body.next_cursor).toBeNull();
  });

  it('Scenario: a row arriving, or the cursor row deleted, between pages', async () => {
    await fill(30);
    const one = await list(aung);
    const last = one.body.items.at(-1).id as string;
    await add(U.E004, 'booking.new', at('11:30:00'));
    await t.prisma.notifications.update({
      where: { id: last },
      data: { deleted_at: at('11:31:00') },
    });
    const two = await list(aung, `?cursor=${one.body.next_cursor}`);
    expect(two.status).toBe(200);
    expect(two.body.items).toHaveLength(5);
  });

  it('Scenario: limit 1 and 100 answer; 0, 101 and abc are 400 on limit', async () => {
    await fill(3);
    expect((await list(aung, '?limit=1')).body.items).toHaveLength(1);
    expect((await list(aung, '?limit=100')).status).toBe(200);
    const bad = async (value: string) => (await list(aung, `?limit=${value}`)).body.errors[0];
    expect(await bad('0')).toMatchObject({
      field: 'limit',
      code: 'too_small',
      params: { minimum: 1 },
    });
    expect(await bad('101')).toMatchObject({
      field: 'limit',
      code: 'too_big',
      params: { maximum: 100 },
    });
    expect(await bad('abc')).toMatchObject({ field: 'limit', code: 'invalid_type' });
  });

  it('Scenario: a cursor that is not valid or names another user is 400 on cursor', async () => {
    await add(U.E005, 'booking.new', at('09:00:00'), { id: idN(9) });
    const other = Buffer.from(idN(9)).toString('base64url');
    for (const cursor of ['not-a-cursor', other]) {
      const res = await list(aung, `?cursor=${cursor}`);
      expect(res.status).toBe(400);
      expect(res.body.errors[0].field).toBe('cursor');
    }
    expect((await list(min)).body.items).toHaveLength(1);
  });
});

describe('add-notifications-inbox · P8.NTF.01 / 02 · filters and the unread count', () => {
  it('Scenario: unread and category filters, and category 7 is invalid_value', async () => {
    await add(U.E004, 'booking.new', at('09:30:00'), { read: true });
    await add(U.E004, 'sale.finished_for_you', at('10:37:00'));
    await add(U.E004, 'login.new_device', at('08:00:00'));
    const codes = async (query: string) =>
      (await list(aung, query)).body.items.map((item: { type_code: string }) => item.type_code);
    expect(await codes('?unread=true')).toHaveLength(2);
    expect(await codes('?category=1')).toStrictEqual(['booking.new']);
    expect(await codes('?category=1&category=6')).toStrictEqual([
      'booking.new',
      'login.new_device',
    ]);
    const bad = await list(aung, '?category=7');
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0]).toMatchObject({ field: 'category', code: 'invalid_value' });
  });

  it('Scenario: the count is exact, ignores the filters and is not capped', async () => {
    for (let k = 0; k < 100; k += 1) {
      await add(U.E005, 'booking.new', new Date(at('08:00:00').getTime() + k * 60_000));
    }
    await add(U.E005, 'booking.new', at('07:00:00'), { read: true });
    await add(U.E005, 'login.new_device', at('07:30:00'), { deleted: true });
    const count = await t.http.get('/api/v1/notifications/unread-count').set('Cookie', min.cookie);
    expect(count.body).toStrictEqual({ count: 100 });
    expect((await list(min, '?category=6&limit=1')).body.unread_count).toBe(100);
  });
});
