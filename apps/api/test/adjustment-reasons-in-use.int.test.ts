import { REFUND_DAMAGED_REASON_ID, adjustmentReasonSchema } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { REASON, auditTracker, resetReasons } from './helpers/product-catalogue.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-product-lines task 2.2 — inventory "Every staff member lists the active adjustment reasons" and "An
// adjustment reason is disabled or enabled, never deleted" for P6.RSN.01 (`used_by_setting`) and P6.RSN.04
// (409 `reason_in_use_by_setting`) — design D10 · PL4 ★ · PC8 ★. U Kyaw Zin (E001) is the admin, Ko Aung
// (E004) a barber. The reasons are the base-seeded write-off reason beside the fixture reasons Damaged (1),
// Lost (2), Entry error (3); the setting has its default (the write-off reason) unless a scenario sets it.
// Monday 05/Oct/2026, 10:00 AM MMT.
const KEY = 'stock.refund_damaged_reason_id';
const WRITE_OFF = REFUND_DAMAGED_REASON_ID;
const { ENTRY_ERROR, LOST } = REASON;
const SETTINGS = '/api/v1/settings';
const REASONS = '/api/v1/stock-adjustment-reasons';

let s: SeededApp;
let trail: ReturnType<typeof auditTracker>;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'), { poolSize: 8 });
  trail = auditTracker(s.prisma, 'stock_adjustment_reasons');
  await cookieOf('E001');
  await cookieOf('E004');
});
beforeEach(async () => {
  await trail.mark();
});
afterAll(() => s.close());

const cookieOf = async (who: FixturePerson) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return cookie;
};
const putSetting = async (value: string) =>
  s.http
    .put(`${SETTINGS}/${KEY}`)
    .set('Cookie', await cookieOf('E001'))
    .send({ value });
const resetSetting = async () =>
  s.http
    .post(`${SETTINGS}/${KEY}/reset`)
    .set('Cookie', await cookieOf('E001'))
    .send({});
const disable = async (id: string) =>
  s.http
    .post(`${REASONS}/${id}/status`)
    .set('Cookie', await cookieOf('E001'))
    .send({ status: 0 });
const list = async (who: FixturePerson) => s.http.get(REASONS).set('Cookie', await cookieOf(who));
const usedBy = (body: { items: unknown[] }) =>
  Object.fromEntries(
    body.items.map((item) => {
      const reason = adjustmentReasonSchema.parse(item);
      return [reason.id, reason.used_by_setting];
    }),
  );
const status = async (id: string) =>
  (await s.prisma.stock_adjustment_reasons.findUniqueOrThrow({ where: { id } })).status;

/** The state every scenario starts from: the reasons as the fixture has them and the setting at its default. */
async function putBack(): Promise<void> {
  await resetReasons(s.prisma);
  const res = await resetSetting();
  expect(res.status).toBe(200);
}

describe('add-product-lines · inventory · used_by_setting follows the write-off setting', () => {
  it('Scenario: the default — the write-off reason carries the key, the others carry null', async () => {
    const res = await list('E004');
    expect(res.status).toBe(200);
    expect(usedBy(res.body)).toStrictEqual({
      [REASON.DAMAGED]: null,
      [WRITE_OFF]: KEY,
      [LOST]: null,
      [ENTRY_ERROR]: null,
    });
  });

  it('Scenario: the setting points at another reason — the key moves to Entry error, also in a rename and a reorder', async () => {
    try {
      expect((await putSetting(ENTRY_ERROR)).status).toBe(200);
      const res = await list('E004');
      expect(usedBy(res.body)).toStrictEqual({
        [REASON.DAMAGED]: null,
        [WRITE_OFF]: null,
        [LOST]: null,
        [ENTRY_ERROR]: KEY,
      });
      const cookie = await cookieOf('E001');
      const stamp = adjustmentReasonSchema.parse(
        res.body.items.find((item: { id: string }) => item.id === ENTRY_ERROR),
      ).updated_at;
      const renamed = await s.http
        .patch(`${REASONS}/${ENTRY_ERROR}`)
        .set('Cookie', cookie)
        .send({ name_en: 'Typing mistake', expected_updated_at: stamp });
      expect(renamed.status).toBe(200);
      expect(adjustmentReasonSchema.parse(renamed.body).used_by_setting).toBe(KEY);
      const ids = res.body.items.map((item: { id: string }) => item.id);
      const reordered = await s.http.put(`${REASONS}/order`).set('Cookie', cookie).send({ ids });
      expect(reordered.status).toBe(200);
      expect(usedBy(reordered.body)[ENTRY_ERROR]).toBe(KEY);
    } finally {
      await putBack();
    }
  });
});

describe('add-product-lines · inventory · Disabling the write-off reason is refused', () => {
  it('Scenario: the write-off reason in use — 409 reason_in_use_by_setting with context.key, the reason stays ACTIVE, no audit row', async () => {
    const before = (
      await s.prisma.stock_adjustment_reasons.findUniqueOrThrow({ where: { id: WRITE_OFF } })
    ).updated_at;
    const res = await disable(WRITE_OFF);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'reason_in_use_by_setting', context: { key: KEY } });
    const after = await s.prisma.stock_adjustment_reasons.findUniqueOrThrow({
      where: { id: WRITE_OFF },
    });
    expect([after.status, after.updated_at]).toStrictEqual([1, before]);
    expect(await trail.rows()).toStrictEqual([]);
  });

  it('Scenario: after the setting moved — the old reason can be disabled, the new one cannot', async () => {
    try {
      expect((await putSetting(ENTRY_ERROR)).status).toBe(200);
      const first = await disable(WRITE_OFF);
      expect(first.status).toBe(200);
      expect(adjustmentReasonSchema.parse(first.body)).toMatchObject({
        id: WRITE_OFF,
        status: 0,
        used_by_setting: null,
      });
      const second = await disable(ENTRY_ERROR);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({
        code: 'reason_in_use_by_setting',
        context: { key: KEY },
      });
      expect(await status(ENTRY_ERROR)).toBe(1);
      expect((await trail.rows()).map((row) => row.action)).toStrictEqual([
        'stock_adjustment_reason.disable',
      ]);
    } finally {
      await putBack();
    }
  });

  it('a reason that is not the setting’s value is disabled and enabled as before', async () => {
    const off = await disable(LOST);
    expect(off.status).toBe(200);
    expect(adjustmentReasonSchema.parse(off.body).used_by_setting).toBeNull();
    const on = await s.http
      .post(`${REASONS}/${LOST}/status`)
      .set('Cookie', await cookieOf('E001'))
      .send({ status: 1 });
    expect(on.status).toBe(200);
    await putBack();
  });
});

describe('add-product-lines · inventory · A disable and a setting change at the same moment', () => {
  // One connection holds Entry error `FOR UPDATE` (what any write of the row does) while both requests are
  // sent in a known order; the row's lock queue then lets them through one after the other.
  const holding = async (first: () => Promise<unknown>, second: () => Promise<unknown>) => {
    const pending: Promise<unknown>[] = [];
    await s.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_adjustment_reasons WHERE id = ${ENTRY_ERROR}::uuid FOR UPDATE`;
      pending.push(first());
      await new Promise((done) => setTimeout(done, 500));
      pending.push(second());
      await new Promise((done) => setTimeout(done, 500));
    });
    return Promise.all(pending);
  };

  it('Scenario: the disable gets the row first — it answers 200 and the setting answers 400 reason_inactive', async () => {
    try {
      const [disabled, set] = await holding(
        () => disable(ENTRY_ERROR),
        () => putSetting(ENTRY_ERROR),
      );
      expect(disabled).toMatchObject({ status: 200 });
      expect(set).toMatchObject({
        status: 400,
        body: { errors: [{ field: 'value', code: 'reason_inactive' }] },
      });
      expect(await status(ENTRY_ERROR)).toBe(0);
    } finally {
      await putBack();
    }
  });

  it('Scenario: the setting gets the row first — it answers 200 and the disable answers 409 reason_in_use_by_setting', async () => {
    try {
      const [set, disabled] = await holding(
        () => putSetting(ENTRY_ERROR),
        () => disable(ENTRY_ERROR),
      );
      expect(set).toMatchObject({ status: 200 });
      expect(disabled).toMatchObject({
        status: 409,
        body: { code: 'reason_in_use_by_setting', context: { key: KEY } },
      });
      expect(await status(ENTRY_ERROR)).toBe(1);
    } finally {
      await putBack();
    }
  });
});
