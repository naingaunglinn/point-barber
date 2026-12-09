import { randomUUID } from 'node:crypto';

import { AuditSource, UiLanguage } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  AUDIT_IDS,
  ENTITY,
  FINISH_REQUEST_ID,
  R1_DEVICE,
  insertAuditRow,
  insertSpecRows,
  mmt,
} from './builders/audit.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-audit-log-screen tasks 2.2 (public part), 2.4, 2.5, 2.6 and 3.1 — the specs of the audit capability: who reads the
// log, which rows a branch-scope holder sees, the filters, the dates, the order and paging, the row and the detail, the
// redaction and the read-only log (P8.AUD.01 / 02 · P8-RULE-06 · API-PERM-03). Monday 05/Oct/2026 10:00 AM MMT; U Kyaw
// Zin is Admin, Ma Hnin Manager at B3, Ko Zaw Manager at B1, Ko Aung Barber at B3. The private rows have their own file
// (audit-private.int.test.ts).
const { B1, B3 } = FIXTURE_IDS.branches;
const U = FIXTURE_IDS.users;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const DAY = 'from=2026-10-05&to=2026-10-05';
let t: SeededApp;

const A = AUDIT_IDS;
const SALE_ITEM_ID = randomUUID();
const BOOKING_ID = randomUUID();
const JOB_ID = '0197f4a0-0000-7000-8000-000000000041';
const BOUNDARY_LATE = '0197f4a0-0000-7000-8000-000000000042';
const BOUNDARY_EARLY = '0197f4a0-0000-7000-8000-000000000043';
const SALE_ITEM_ROW = '0197f4a0-0000-7000-8000-000000000044';
const BOOKING_ROW = '0197f4a0-0000-7000-8000-000000000045';
const NESTED_ROW = '0197f4a0-0000-7000-8000-000000000046';

beforeAll(async () => {
  // The seed writes its own audit rows at the clock's instant: seed on an earlier day, then move to the scenario's.
  const clock = new FixedClock(new Date('2026-09-20T10:00:00+06:30'));
  t = await seededApp(clock);
  clock.set(NOW);
  // The names of the actors are read in the caller's language; the scenarios read English.
  await t.prisma.users.updateMany({ data: { ui_language: UiLanguage.EN } });
  await insertSpecRows(t.prisma);
  // Rows at the Myanmar-midnight boundary of the default week (29/Sep = 05/Oct − 6).
  await insertAuditRow(t.prisma, {
    id: BOUNDARY_EARLY,
    at: mmt('2026-09-28', '23:59'),
    actor: U.E001,
    action: 'boundary.early',
    entityType: 'branches',
    entityId: B3,
    branch: B3,
  });
  await insertAuditRow(t.prisma, {
    id: BOUNDARY_LATE,
    at: mmt('2026-09-29', '00:00'),
    actor: U.E001,
    action: 'boundary.late',
    entityType: 'branches',
    entityId: B3,
    branch: B3,
  });
  // A job row (no actor, no session), an INSERT of six non-null keys, a secret and a nested secret.
  await insertAuditRow(t.prisma, {
    id: JOB_ID,
    at: mmt('2026-10-04', '01:00'),
    actor: null,
    source: AuditSource.SYSTEM_JOB,
    action: 'job.run',
    entityType: 'jobs',
    branch: null,
  });
  await insertAuditRow(t.prisma, {
    id: SALE_ITEM_ROW,
    at: mmt('2026-10-04', '02:00'),
    actor: U.E001,
    source: AuditSource.DB_TRIGGER,
    action: 'INSERT',
    entityType: 'sale_items',
    entityId: SALE_ITEM_ID,
    branch: B3,
    after: {
      sale_id: ENTITY.sale,
      service_id: randomUUID(),
      quantity: 1,
      unit_amount: 8_000,
      total_amount: 8_000,
      note: 'first',
      discount_note: null,
    },
  });
  await insertAuditRow(t.prisma, {
    id: BOOKING_ROW,
    at: mmt('2026-10-04', '03:00'),
    actor: U.E001,
    action: 'booking.update',
    entityType: 'bookings',
    entityId: BOOKING_ID,
    branch: B3,
    before: { manage_token_hash: 'old-hash', note: 'a' },
    after: { manage_token_hash: 'new-hash', note: 'b' },
  });
  await insertAuditRow(t.prisma, {
    id: NESTED_ROW,
    at: mmt('2026-10-04', '04:00'),
    actor: U.E001,
    action: 'settings.update',
    entityType: 'settings',
    branch: null,
    before: { provider: { client_secret: 'x', name: 'old' }, id_token: 'abc' },
    after: { provider: { client_secret: 'y', name: 'new' }, id_token: 'def' },
  });
}, 90_000);
afterAll(() => t.close());

const get = async (person: keyof typeof FIXTURE_IDS.employees, path: string) => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/audit-events${path}`).set('Cookie', cookie);
};
const idsOf = (res: { body: { items: { id: string }[] } }): string[] =>
  res.body.items.map((item) => item.id);
const ZIN = 'E001';
const HNIN = 'E002';
const ZAW = 'E003';
const AUNG = 'E004';

describe('audit · Only audit.view holders read the log', () => {
  it('Scenario: A barber asks for the list', async () => {
    const res = await get(AUNG, '');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'audit.view' } });
  });

  it('Scenario: A barber asks for one row — his own sale.finish', async () => {
    const res = await get(AUNG, `/${A.R6}`);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'audit.view' } });
  });

  it('answers 401 without a session', async () => {
    expect((await t.http.get('/api/v1/audit-events')).status).toBe(401);
  });
});

describe('audit · A branch-scope holder sees the rows of their branches', () => {
  it('Scenario: Ma Hnin lists the morning', async () => {
    const res = await get(HNIN, `?${DAY}`);
    expect(res.status).toBe(200);
    // R1 (B3), R3 (her own), R5 (her own, B1), R6 and R6t (B3) — not R2 (B1) or R4 (no branch).
    expect(idsOf(res)).toStrictEqual([A.R6t, A.R6, A.R5, A.R3, A.R1]);
    expect(res.body.total).toBeNull();
  });

  it('Scenario: Another branch’s row by id', async () => {
    const res = await get(HNIN, `/${A.R2}`);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found' });
  });

  it('Scenario: Ko Zaw does not see B3', async () => {
    const res = await get(ZAW, `?${DAY}`);
    expect(idsOf(res)).toStrictEqual([A.R5, A.R2]);
  });
});

describe('audit · Rows without a branch need company scope, except the caller’s own rows', () => {
  it('Scenario: Ma Hnin’s own customer edit', async () => {
    const res = await get(HNIN, `/${A.R3}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      action: 'customer.update',
      branch_id: null,
      actor: { display_name: 'Ma Hnin' },
    });
  });

  it('Scenario: Someone else’s branch-less row', async () => {
    const res = await get(HNIN, `/${A.R4}`);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found' });
  });

  it('Scenario: The company admin sees every non-private row — 7 rows', async () => {
    const res = await get(ZIN, `?${DAY}`);
    expect(idsOf(res)).toStrictEqual([A.R6t, A.R6, A.R5, A.R4, A.R3, A.R2, A.R1]);
  });
});

describe('audit · Hidden rows leak nothing', () => {
  it('Scenario: Pages hold only visible rows', async () => {
    const first = await get(HNIN, `?${DAY}&limit=2`);
    expect(idsOf(first)).toStrictEqual([A.R6t, A.R6]);
    expect(first.body.next_cursor).not.toBeNull();
    const second = await get(HNIN, `?${DAY}&limit=2&cursor=${first.body.next_cursor}`);
    expect(idsOf(second)).toStrictEqual([A.R5, A.R3]);
    expect(second.body.next_cursor).not.toBeNull();
    const third = await get(HNIN, `?${DAY}&limit=2&cursor=${second.body.next_cursor}`);
    expect(idsOf(third)).toStrictEqual([A.R1]);
    expect(third.body.next_cursor).toBeNull();
    for (const page of [first, second, third]) expect(page.body.total).toBeNull();
  });

  it('refuses a cursor that does not decode', async () => {
    const res = await get(HNIN, `?${DAY}&cursor=not-a-cursor`);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'cursor' }] });
  });
});

describe('audit · The list is filtered by entity, actor, branch, source, action prefix and request', () => {
  it('Scenario: One record’s history', async () => {
    const res = await get(ZIN, `?entity_type=branches&entity_id=${B3}&${DAY}`);
    expect(idsOf(res)).toStrictEqual([A.R1]);
  });

  it('Scenario: Action prefix and source', async () => {
    const res = await get(ZIN, `?${DAY}&action=branch.&source=1`);
    expect(idsOf(res)).toStrictEqual([A.R2, A.R1]);
  });

  it('Scenario: A branch filter outside the grant', async () => {
    const res = await get(HNIN, `?${DAY}&branch_id=${B1}`);
    expect(res.status).toBe(200);
    expect(idsOf(res)).toStrictEqual([A.R5]);
  });

  it('filters by several branches and by actor', async () => {
    expect(idsOf(await get(ZIN, `?${DAY}&branch_id=${B1}&branch_id=${B3}`))).toStrictEqual([
      A.R6t,
      A.R6,
      A.R5,
      A.R2,
      A.R1,
    ]);
    expect(idsOf(await get(ZIN, `?${DAY}&actor_user_id=${U.E002}`))).toStrictEqual([A.R5, A.R3]);
  });

  it('filters by several sources', async () => {
    const res = await get(ZIN, `?${DAY}&source=2&source=3`);
    expect(idsOf(res)).toStrictEqual([A.R6t]);
  });

  it('Scenario: The rows of one request', async () => {
    const res = await get(ZIN, `?request_id=${FINISH_REQUEST_ID}`);
    expect(idsOf(res)).toStrictEqual([A.R6t, A.R6]);
  });

  it('Scenario: A wrong source', async () => {
    const res = await get(ZIN, '?source=4');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'source' }] });
  });
});

describe('audit · Dates select occurred_at by Myanmar day, the last 7 days by default, at most 366 days', () => {
  it('Scenario: The default week starts at Myanmar midnight', async () => {
    const res = await get(ZIN, '?action=boundary.');
    // 29/Sep 12:00 AM is in, 28/Sep 11:59 PM is not.
    expect(idsOf(res)).toStrictEqual([BOUNDARY_LATE]);
  });

  it('Scenario: 366 days pass, 367 do not', async () => {
    const ok = await get(ZIN, '?from=2025-10-05&to=2026-10-05');
    expect(ok.status).toBe(200);
    const long = await get(ZIN, '?from=2025-10-04&to=2026-10-05');
    expect(long.status).toBe(422);
    expect(long.body).toMatchObject({ code: 'range_too_long', context: { max_days: 366 } });
  });

  it('Scenario: from after to', async () => {
    const res = await get(ZIN, '?from=2026-10-05&to=2026-10-04');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'to' }] });
  });
});

describe('audit · Rows are newest first, 25 a page by default', () => {
  it('Scenario: Two rows in the same second — R6t before R6', async () => {
    const res = await get(ZIN, `?${DAY}&action=sale.finish`);
    expect(idsOf(res)).toStrictEqual([A.R6]);
    const both = await get(ZIN, `?request_id=${FINISH_REQUEST_ID}`);
    expect(idsOf(both)).toStrictEqual([A.R6t, A.R6]);
    expect(both.body.items.map((item: { occurred_at: string }) => item.occurred_at)).toStrictEqual([
      '2026-10-05T10:42:00+06:30',
      '2026-10-05T10:42:00+06:30',
    ]);
  });

  it('Scenario: The limit bounds', async () => {
    expect((await get(ZIN, '?limit=100')).status).toBe(200);
    const res = await get(ZIN, '?limit=101');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'limit', code: 'too_big' }] });
    expect((await get(ZIN, '?limit=0')).body).toMatchObject({
      errors: [{ field: 'limit', code: 'too_small' }],
    });
  });
});

describe('audit · Each row names the actor, the device, the action, the entity, the branch and the reason', () => {
  it('Scenario: An app row', async () => {
    const res = await get(ZIN, `?entity_type=branches&entity_id=${B3}&${DAY}`);
    expect(res.body.items).toStrictEqual([
      {
        id: A.R1,
        occurred_at: '2026-10-05T09:10:00+06:30',
        source: 1,
        action: 'branch.update',
        entity_type: 'branches',
        entity_id: B3,
        branch_id: B3,
        actor: { user_id: U.E001, display_name: 'U Kyaw Zin' },
        device_label: R1_DEVICE,
        reason: null,
        has_changes: true,
        request_id: null,
        link_path: `/settings/branches/${B3}`,
      },
    ]);
  });

  it('Scenario: A job row', async () => {
    const res = await get(ZIN, '?from=2026-10-04&to=2026-10-04&source=3');
    expect(res.body.items).toMatchObject([
      { id: JOB_ID, source: 3, actor: null, device_label: null, link_path: null },
    ]);
  });

  it('links a sale and the sale of a sale item, and nothing for an entity without a page', async () => {
    const res = await get(ZIN, `?${DAY}&entity_type=sales`);
    expect(res.body.items.map((item: { link_path: string }) => item.link_path)).toStrictEqual([
      `/sales/${ENTITY.sale}`,
      `/sales/${ENTITY.sale}`,
    ]);
    const item = await get(ZIN, `?from=2026-10-04&to=2026-10-04&entity_type=sale_items`);
    expect(item.body.items[0]).toMatchObject({ link_path: `/sales/${ENTITY.sale}` });
    const customer = await get(ZIN, `?${DAY}&entity_type=customers`);
    expect(
      customer.body.items.map((row: { link_path: string | null }) => row.link_path),
    ).toStrictEqual([null, null]);
  });
});

describe('audit · The detail shows the changed fields with label keys and the images', () => {
  it('Scenario: The B3 phone', async () => {
    const res = await get(ZIN, `/${A.R1}`);
    expect(res.status).toBe(200);
    expect(res.body.changes).toStrictEqual([
      { field: 'phone', label_key: 'field.branches.phone', before: null, after: '09 7700 0003' },
    ]);
    expect(res.body).toMatchObject({
      before_data: { phone: null },
      after_data: { phone: '09 7700 0003' },
      related: [],
    });
  });

  it('Scenario: An insert lists its values — six non-null keys', async () => {
    const res = await get(ZIN, `/${SALE_ITEM_ROW}`);
    expect(res.body.changes).toHaveLength(6);
    for (const change of res.body.changes as { before: unknown; field: string }[]) {
      expect(change.before).toBeNull();
    }
    expect(res.body.changes.map((change: { field: string }) => change.field)).toStrictEqual([
      'note',
      'quantity',
      'sale_id',
      'service_id',
      'total_amount',
      'unit_amount',
    ]);
  });

  it('a key that is missing on one side counts as null and equal values are dropped', async () => {
    const res = await get(ZIN, `/${A.R6}`);
    expect(res.body.changes).toStrictEqual([
      { field: 'status', label_key: 'field.sales.status', before: 1, after: 2 },
    ]);
  });
});

describe('audit · Secrets are never shown', () => {
  it('Scenario: A booking row with its manage token hash', async () => {
    const res = await get(ZIN, `/${BOOKING_ROW}`);
    expect(res.body.before_data).toStrictEqual({ manage_token_hash: '•••', note: 'a' });
    expect(res.body.after_data).toStrictEqual({ manage_token_hash: '•••', note: 'b' });
    // The masked key reads the same on both sides, so it is never "changed".
    expect(res.body.changes).toStrictEqual([
      { field: 'note', label_key: 'field.bookings.note', before: 'a', after: 'b' },
    ]);
  });

  it('Scenario: A nested secret', async () => {
    const res = await get(ZIN, `/${NESTED_ROW}`);
    expect(res.body.before_data).toStrictEqual({
      provider: { client_secret: '•••', name: 'old' },
      id_token: '•••',
    });
    expect(JSON.stringify(res.body)).not.toContain('"x"');
    expect(res.body.changes).toStrictEqual([
      {
        field: 'provider',
        label_key: 'field.settings.provider',
        before: { client_secret: '•••', name: 'old' },
        after: { client_secret: '•••', name: 'new' },
      },
    ]);
  });
});

describe('audit · The detail lists the visible rows of the same request', () => {
  it('Scenario: The finish and its trigger row', async () => {
    const res = await get(ZIN, `/${A.R6}`);
    expect(res.body.related).toMatchObject([{ id: A.R6t, source: 2, entity_type: 'sales' }]);
    const back = await get(ZIN, `/${A.R6t}`);
    expect(idsOf({ body: { items: back.body.related } })).toStrictEqual([A.R6]);
  });

  it('a row without a request id has related = []', async () => {
    expect((await get(ZIN, `/${A.R2}`)).body.related).toStrictEqual([]);
  });

  it('a malformed id is 400 and an unknown id is 404', async () => {
    expect((await get(ZIN, '/not-a-uuid')).status).toBe(400);
    const missing = await get(ZIN, `/${randomUUID()}`);
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ code: 'not_found' });
  });
});

describe('audit · The log is read-only and reading it writes no audit row', () => {
  it('Scenario: Reading leaves no trace', async () => {
    const before = await t.prisma.audit_events.count();
    await get(ZIN, `?${DAY}`);
    await get(ZIN, `/${A.R1}`);
    await get(HNIN, `/${A.R2}`);
    expect(await t.prisma.audit_events.count()).toBe(before);
  });

  it('Scenario: No write route', async () => {
    const { cookie } = await t.signIn(ZIN);
    const before = await t.prisma.audit_events.count();
    const calls = [
      () => t.http.delete(`/api/v1/audit-events/${A.R1}`),
      () => t.http.patch(`/api/v1/audit-events/${A.R1}`).send({ reason: 'x' }),
      () => t.http.post(`/api/v1/audit-events/${A.R1}`).send({}),
      () => t.http.post('/api/v1/audit-events').send({}),
    ];
    for (const call of calls) {
      const res = await call().set('Cookie', cookie);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: 'not_found' });
    }
    expect(await t.prisma.audit_events.count()).toBe(before);
    expect(await t.prisma.audit_events.findUnique({ where: { id: A.R1 } })).not.toBeNull();
  });
});
