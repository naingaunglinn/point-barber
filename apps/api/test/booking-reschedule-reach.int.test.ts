import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { uuidV7 } from '../src/common/http/uuid-v7.js';
import { E, type ChangeWorld, changeWorld, who } from './helpers/booking-change.js';

// add-booking-reschedule-cancel task 2.1, the read side (tests first — permission, CG-TEST-03): who may call P3.BKG.07,
// P3.BKG.11 and P3.BKG.12 (P3-RULE-11 · D-BKG-13 · API-PERM-02 · API-PERM-03 · design D2). A refusal writes nothing.
// Clock: Monday 05/Oct/2026 10:00 AM MMT. BK-SU = Ma Su · Ko Aung · B3 · 2:00 PM · Haircut 10,000.
let w: ChangeWorld;
let su = '';
beforeAll(async () => {
  w = await changeWorld();
  su = await w.su();
}, 120_000);
afterEach(async () => {
  // a refusal (and a preview) must have left the booking where it was
  const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: su } });
  expect([row.booked_employee_id, row.starts_at.toISOString()]).toStrictEqual([
    E.E004,
    '2026-10-05T07:30:00.000Z',
  ]);
});
afterAll(() => w.close());

const forbidden = {
  status: 403,
  body: { code: 'forbidden', context: { required: 'booking.update' } },
};

describe('who may preview a reschedule (P3.BKG.07)', () => {
  it('Scenario: the booked barber moves his own booking — 200', async () => {
    const res = await w.preview(who.aung, su, {});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ available: true, booking_id: su });
  });

  it('Scenario: the booked barber hands it to another barber — 403 with context.required = booking.update', async () => {
    const before = await w.written();
    const res = await w.preview(who.aung, su, { booked_employee_id: E.E005 });
    expect({ status: res.status, body: res.body }).toMatchObject(forbidden);
    expect(await w.written()).toStrictEqual(before);
  });

  it('Scenario: another barber of the branch (booking.view only) — 403', async () => {
    const res = await w.preview(who.min, su, {});
    expect({ status: res.status, body: res.body }).toMatchObject(forbidden);
  });

  it('Scenario: a Manager of another branch — 403', async () => {
    const res = await w.preview(who.zaw, su, {});
    expect(res.status).toBe(403);
  });

  it('Scenario: the branch Manager and the Admin — 200, also with a new barber', async () => {
    const toMin = await w.preview(who.hnin, su, { booked_employee_id: E.E005 });
    expect(toMin.status).toBe(200);
    const back = await w.preview(who.kyawZin, su, { booked_employee_id: E.E004 });
    expect(back.status).toBe(200);
  });

  it('Scenario: an unknown booking — 404 not_found', async () => {
    const res = await w.postAs(who.hnin, `/v1/bookings/${uuidV7(Date.now())}/reschedule/preview`, {
      starts_at: '2026-10-05T15:00:00+06:30',
      expected_updated_at: '2026-10-05T09:30:00.000+06:30',
    });
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });
});

describe('who may read the reschedule availability (P3.BKG.11 / 12)', () => {
  const slots = (id: string, query = '') =>
    `/v1/bookings/${id}/availability/slots?date=2026-10-05${query}`;

  it('Scenario: the booked barber reads his own slots — 200, with or without his own employee_id', async () => {
    expect((await w.getAs(who.aung, slots(su))).status).toBe(200);
    expect((await w.getAs(who.aung, slots(su, `&employee_id=${E.E004}`))).status).toBe(200);
  });

  it('Scenario: the barber asks for another barber’s slots — 403 with context.required = booking.update', async () => {
    const res = await w.getAs(who.aung, slots(su, `&employee_id=${E.E005}`));
    expect({ status: res.status, body: res.body }).toMatchObject(forbidden);
    const dates = await w.getAs(
      who.aung,
      `/v1/bookings/${su}/availability/dates?employee_id=${E.E005}`,
    );
    expect(dates.status).toBe(403);
  });

  // API-PERM-03 / decide() row 8: a READ of a booking outside the caller's branches is hidden — 404, as for an unknown
  // id — while a caller of the branch who lacks the code gets 403 (the spec lists 403 for the Manager of another branch;
  // noted in followups.md).
  it('Scenario: another barber — 403; a Manager of another branch — 404 (a read outside the grant is hidden)', async () => {
    expect((await w.getAs(who.min, slots(su))).status).toBe(403);
    expect((await w.getAs(who.zaw, slots(su))).status).toBe(404);
    expect((await w.getAs(who.min, `/v1/bookings/${su}/availability/dates`)).status).toBe(403);
  });

  it('Scenario: the Manager may name any barber of the branch — 200', async () => {
    expect((await w.getAs(who.hnin, slots(su, `&employee_id=${E.E005}`))).status).toBe(200);
  });

  it('Scenario: an unknown booking — 404', async () => {
    expect((await w.getAs(who.hnin, slots(uuidV7(Date.now())))).status).toBe(404);
  });
});
