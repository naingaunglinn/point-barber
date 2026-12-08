import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { NotificationCatalogue } from '../src/modules/platform/notifications/notification-catalogue.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-notifications-inbox tasks 6.6 – 6.9 — P8.NTF.03 / 04 / 05: marking one notification read is idempotent,
// read-all marks every unread live row up to a moment, delete is soft and idempotent, and each change is
// announced to the caller's room after the commit — never for a repeat. Monday 05/Oct/2026 (fixed clock).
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
const mmt = (local: string) => new Date(`2026-10-05T${local}+06:30`);
const MISSING = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';

let t: SeededApp;
let clock: FixedClock;
let aung: { cookie: string };
let min: { cookie: string };
const typeIds = new Map<string, string>();
const events: { name: string; rooms?: readonly string[]; payload: Record<string, unknown> }[] = [];

async function add(
  userId: string,
  created: Date,
  extra: { id?: string; read?: boolean; deleted?: boolean } = {},
): Promise<string> {
  const id = extra.id ?? randomUUID();
  await t.prisma.notifications.create({
    data: {
      id,
      user_id: userId,
      notification_type_id: typeIds.get('booking.new') ?? '',
      template_key: 'notification.booking.new',
      payload: {},
      created_at: created,
      read_at: extra.read === true ? created : null,
      deleted_at: extra.deleted === true ? created : null,
    },
  });
  return id;
}
const post = (who: { cookie: string }, path: string, body?: object) =>
  body === undefined
    ? t.http.post(path).set('Cookie', who.cookie)
    : t.http.post(path).set('Cookie', who.cookie).send(body);
const row = (id: string) => t.prisma.notifications.findUniqueOrThrow({ where: { id } });
const unread = async (who: { cookie: string }) =>
  (await t.http.get('/api/v1/notifications/unread-count').set('Cookie', who.cookie)).body.count;

beforeAll(async () => {
  clock = new FixedClock(mmt('11:05:00'));
  t = await startSeededApp({ clock });
  t.app.get(NotificationCatalogue).use([type('booking.new', 1)]);
  await t.app.get(TransactionRunner).run((tx) => t.app.get(NotificationTypesSync).run(tx));
  for (const found of await t.prisma.notification_types.findMany())
    typeIds.set(found.code, found.id);
  [aung, min] = await Promise.all([t.signIn('E004'), t.signIn('E005')]);
  for (const name of ['notification.updated', 'notification.read_all']) {
    t.app.get(DomainEvents).on(name, (event) => {
      events.push({ name: event.name, rooms: event.rooms, payload: { ...event.payload } });
    });
  }
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  events.length = 0;
  clock.set(mmt('11:05:00'));
  // hard-delete: CG-TEST-09 — each scenario starts with no notification rows
  await t.prisma.notifications.deleteMany();
});
// The events are delivered as background tasks after the commit.
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('add-notifications-inbox · P8.NTF.03 · Marking one notification read is idempotent', () => {
  it('Scenario: First and second tap — read_at is set once and the count falls once', async () => {
    const id = await add(U.E004, mmt('09:30:00'));
    await add(U.E004, mmt('09:00:00'));
    await add(U.E004, mmt('08:00:00'));
    const first = await post(aung, `/api/v1/notifications/${id}/read`);
    expect(first.status).toBe(200);
    expect(first.body.id).toBe(id);
    expect(new Date(first.body.read_at)).toStrictEqual(mmt('11:05:00'));
    expect(await unread(aung)).toBe(2);
    clock.set(mmt('11:06:00'));
    const second = await post(aung, `/api/v1/notifications/${id}/read`);
    expect(second.status).toBe(200);
    expect(new Date(second.body.read_at)).toStrictEqual(mmt('11:05:00'));
    expect(await unread(aung)).toBe(2);
    expect((await row(id)).read_at).toStrictEqual(mmt('11:05:00'));
  });

  it('writes no audit row', async () => {
    const id = await add(U.E004, mmt('09:30:00'));
    const before = await t.prisma.audit_events.count();
    await post(aung, `/api/v1/notifications/${id}/read`);
    expect(await t.prisma.audit_events.count()).toBe(before);
  });

  it("Scenario: Another user's row — 404 and the row is unchanged", async () => {
    const id = await add(U.E005, mmt('09:00:00'));
    const res = await post(aung, `/api/v1/notifications/${id}/read`);
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    expect((await row(id)).read_at).toBeNull();
  });

  it('Scenario: Unknown id and a deleted row — both 404', async () => {
    const gone = await add(U.E004, mmt('09:00:00'), { deleted: true });
    for (const id of [MISSING, gone]) {
      const res = await post(aung, `/api/v1/notifications/${id}/read`);
      expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    }
    expect((await row(gone)).read_at).toBeNull();
  });

  it('Scenario: No CSRF header — 403 csrf and the row is unchanged', async () => {
    const id = await add(U.E004, mmt('09:30:00'));
    const res = await t.raw.post(`/api/v1/notifications/${id}/read`).set('Cookie', aung.cookie);
    expect([res.status, res.body.code]).toStrictEqual([403, 'csrf']);
    expect((await row(id)).read_at).toBeNull();
  });

  it('signed out is 401', async () => {
    const id = await add(U.E004, mmt('09:30:00'));
    const res = await t.http.post(`/api/v1/notifications/${id}/read`);
    expect(res.status).toBe(401);
  });
});

describe('add-notifications-inbox · P8.NTF.04 · Mark all read marks every unread live row up to a moment', () => {
  // Ko Aung: 56 rows 08:00 – 08:55, the 10 oldest read, so 46 unread (08:10 – 08:55).
  async function fiftySix() {
    for (let k = 0; k < 56; k += 1) {
      const minute = String(k).padStart(2, '0');
      await add(U.E004, mmt(`08:${minute}:00`), { read: k < 10 });
    }
    await add(U.E005, mmt('08:20:00'));
  }

  it('Scenario: Everything — no body marks 46 rows and leaves Ko Min alone', async () => {
    await fiftySix();
    const res = await post(aung, '/api/v1/notifications/read-all');
    expect([res.status, res.body]).toStrictEqual([200, { updated_count: 46, unread_count: 0 }]);
    expect(await unread(min)).toBe(1);
  });

  it('Scenario: Up to a moment — 08:30 marks the rows 08:10 – 08:30 (21) and 25 stay unread', async () => {
    await fiftySix();
    const res = await post(aung, '/api/v1/notifications/read-all', {
      up_to: '2026-10-05T08:30:00+06:30',
    });
    expect([res.status, res.body]).toStrictEqual([200, { updated_count: 21, unread_count: 25 }]);
  });

  it('Scenario: Nothing to mark and a deleted row — 0 and the deleted row keeps read_at null', async () => {
    const gone = await add(U.E004, mmt('09:00:00'), { deleted: true });
    const res = await post(aung, '/api/v1/notifications/read-all');
    expect([res.status, res.body]).toStrictEqual([200, { updated_count: 0, unread_count: 0 }]);
    expect((await row(gone)).read_at).toBeNull();
  });

  it('Scenario: A bad moment — 400 validation on up_to / invalid_format', async () => {
    const res = await post(aung, '/api/v1/notifications/read-all', { up_to: 'yesterday' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation');
    expect(res.body.errors[0]).toMatchObject({ field: 'up_to', code: 'invalid_format' });
  });
});

describe('add-notifications-inbox · P8.NTF.05 · A user deletes their own notification softly', () => {
  it('Scenario: Delete and repeat — 204 twice, deleted_at set once, the count 3 → 2', async () => {
    const id = await add(U.E004, mmt('09:30:00'));
    await add(U.E004, mmt('09:00:00'));
    await add(U.E004, mmt('08:00:00'));
    clock.set(mmt('11:10:00'));
    const first = await t.http.delete(`/api/v1/notifications/${id}`).set('Cookie', aung.cookie);
    expect(first.status).toBe(204);
    clock.set(mmt('11:12:00'));
    const again = await t.http.delete(`/api/v1/notifications/${id}`).set('Cookie', aung.cookie);
    expect(again.status).toBe(204);
    expect((await row(id)).deleted_at).toStrictEqual(mmt('11:10:00'));
    const list = await t.http.get('/api/v1/notifications').set('Cookie', aung.cookie);
    expect([list.body.items.length, list.body.unread_count]).toStrictEqual([2, 2]);
  });

  it("Scenario: Another user's row — 404 and no deleted_at; an unknown id is 404 too", async () => {
    const id = await add(U.E005, mmt('09:00:00'));
    for (const target of [id, MISSING]) {
      const res = await t.http.delete(`/api/v1/notifications/${target}`).set('Cookie', aung.cookie);
      expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    }
    expect((await row(id)).deleted_at).toBeNull();
  });
});

describe('add-notifications-inbox · P8 §15 · The changes are announced to the caller after the commit', () => {
  it('Scenario: Phone marks one read — one notification.updated change=read, unread_count 2, his room only', async () => {
    const id = await add(U.E004, mmt('09:30:00'));
    await add(U.E004, mmt('09:00:00'));
    await add(U.E004, mmt('08:00:00'));
    await post(aung, `/api/v1/notifications/${id}/read`);
    await settled();
    expect(events).toStrictEqual([
      {
        name: 'notification.updated',
        rooms: [`user:${U.E004}`],
        payload: { notification_id: id, change: 'read', unread_count: 2 },
      },
    ]);
  });

  it('Scenario: Repeats are silent — a repeat read, a second delete and an empty read-all collect nothing', async () => {
    const read = await add(U.E004, mmt('09:30:00'), { read: true });
    const toDelete = await add(U.E004, mmt('09:00:00'), { read: true });
    await post(aung, `/api/v1/notifications/${read}/read`);
    await t.http.delete(`/api/v1/notifications/${toDelete}`).set('Cookie', aung.cookie);
    await settled();
    expect(events.map((event) => event.payload.change)).toStrictEqual(['deleted']);
    events.length = 0;
    await t.http.delete(`/api/v1/notifications/${toDelete}`).set('Cookie', aung.cookie);
    await post(aung, '/api/v1/notifications/read-all');
    await settled();
    expect(events).toStrictEqual([]);
  });

  it('Scenario: A failed read (another user) collects nothing', async () => {
    const id = await add(U.E005, mmt('09:00:00'));
    await post(aung, `/api/v1/notifications/${id}/read`);
    await settled();
    expect(events).toStrictEqual([]);
  });

  it('Scenario: Mark all — one notification.read_all with unread_count 0 to his room', async () => {
    for (let k = 0; k < 3; k += 1) await add(U.E004, mmt(`08:0${k}:00`));
    await post(aung, '/api/v1/notifications/read-all');
    await settled();
    expect(events).toStrictEqual([
      { name: 'notification.read_all', rooms: [`user:${U.E004}`], payload: { unread_count: 0 } },
    ]);
  });
});
