import { FIXTURE_IDS } from '@point/shared/testing';
import { REFUND_DAMAGED_REASON_ID } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-product-lines task 2.1 — settings spec "The write-off key points only at an ACTIVE reason" and
// "The refund write-off reason is a company setting" (P1.SET.03 · P1.SET.04 · P1-RULE-08 · P6-RULE-07 ·
// Part 6 §13 · API-ERR-03 · API-IDEM-06 · PL4 ★ · design D4 / D10). U Kyaw Zin (E001) is the admin,
// Ma Hnin (E002) a manager. Monday 05/Oct/2026 10:00 AM.
const { B3 } = FIXTURE_IDS.branches;
const { DAMAGED, LOST, ENTRY_ERROR } = FIXTURE_IDS.stockAdjustmentReasons;
const KEY = 'stock.refund_damaged_reason_id';
const API = '/api/v1/settings';
const mmt = (local: string) => new Date(`${local}+06:30`);

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:00:00'), { poolSize: 8 });
});
afterAll(() => s.close());

const cookieOf = async (who: FixturePerson) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return cookie;
};
const put = async (who: FixturePerson, body: object) =>
  s.http
    .put(`${API}/${KEY}`)
    .set('Cookie', await cookieOf(who))
    .send(body);
const reset = async (who: FixturePerson) =>
  s.http
    .post(`${API}/${KEY}/reset`)
    .set('Cookie', await cookieOf(who))
    .send({});
const item = async () => {
  const res = await s.http.get(API).set('Cookie', await cookieOf('E001'));
  return (res.body as { items: Record<string, unknown>[] }).items.find((i) => i.key === KEY);
};
const setStatus = (id: string, status: number) =>
  s.prisma.stock_adjustment_reasons.update({ where: { id }, data: { status } });
/** Back to the seeded state: no company value, every reason ACTIVE. */
const clean = async () => {
  await s.prisma.settings.deleteMany({ where: { key: KEY } });
  await s.prisma.stock_adjustment_reasons.updateMany({ data: { status: 1 } });
};
const written = async () => ({
  rows: await s.prisma.settings.count({ where: { key: KEY } }),
  history: await s.prisma.settings_history.count({ where: { settings: { key: KEY } } }),
  audits: await s.prisma.audit_events.count({
    where: {
      action: { in: ['settings.set', 'settings.reset'] },
      after_data: { path: ['key'], equals: KEY },
    },
  }),
});

describe('add-product-lines · settings · The refund write-off reason is a company setting', () => {
  it('Scenario: The admin sees the default — no row, source default', async () => {
    await clean();
    expect(await item()).toMatchObject({
      definition: {
        type: 'ref:stock_adjustment_reasons',
        module: 'stock',
        default: REFUND_DAMAGED_REASON_ID,
      },
      effective: REFUND_DAMAGED_REASON_ID,
      company_value: null,
      source: 'default',
    });
    expect(await written()).toStrictEqual({ rows: 0, history: 0, audits: 0 });
  });

  it('Scenario: Not for the client — /me.settings has no such member', async () => {
    const res = await s.http.get('/api/v1/me').set('Cookie', await cookieOf('E004'));
    expect(res.status).toBe(200);
    expect(Object.keys((res.body as { settings: object }).settings)).not.toContain(KEY);
  });

  it('Scenario: No branch override — 400 setting_scope, nothing written', async () => {
    await clean();
    const res = await put('E001', { value: ENTRY_ERROR, branch_id: B3 });
    expect([res.status, res.body.code]).toStrictEqual([400, 'setting_scope']);
    expect(await written()).toStrictEqual({ rows: 0, history: 0, audits: 0 });
  });
});

describe('add-product-lines · settings · The write-off key points only at an ACTIVE reason', () => {
  it('Scenario: Entry error becomes the write-off reason — history row and audit row settings.set', async () => {
    await clean();
    const res = await put('E001', { value: ENTRY_ERROR });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      company_value: ENTRY_ERROR,
      effective: ENTRY_ERROR,
      source: 'company',
    });
    const history = await s.prisma.settings_history.findMany({ where: { settings: { key: KEY } } });
    expect(history.map((row) => [row.old_value, row.new_value])).toStrictEqual([
      [null, ENTRY_ERROR],
    ]);
    const audits = await s.prisma.audit_events.findMany({
      where: { action: 'settings.set', after_data: { path: ['key'], equals: KEY } },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.branch_id).toBeNull();
  });

  it('Scenario: A disabled reason is refused — 400 validation, reason_inactive, the key keeps its default', async () => {
    await clean();
    await setStatus(LOST, 0);
    const res = await put('E001', { value: LOST });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'value', code: 'reason_inactive' }],
    });
    expect(await item()).toMatchObject({ effective: REFUND_DAMAGED_REASON_ID, source: 'default' });
    expect(await written()).toStrictEqual({ rows: 0, history: 0, audits: 0 });
  });

  it('Scenario: An unknown reason is refused — reason_inactive', async () => {
    await clean();
    const res = await put('E001', { value: '0199a3f2-0000-7000-8014-0000000000ff' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'value', code: 'reason_inactive' }] });
    expect((await written()).rows).toBe(0);
  });

  it('Scenario: Not a UUID — 400 validation at value, nothing written', async () => {
    await clean();
    const res = await put('E001', { value: 'damaged' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation');
    expect(res.body.errors[0].field).toBe('value');
    expect(res.body.errors[0].code).not.toBe('reason_inactive');
    expect(await written()).toStrictEqual({ rows: 0, history: 0, audits: 0 });
  });

  it('Scenario: A manager cannot set it — 403 company_scope_required, even for an ACTIVE reason', async () => {
    await clean();
    const res = await put('E002', { value: ENTRY_ERROR });
    expect([res.status, res.body.code]).toStrictEqual([403, 'company_scope_required']);
    expect(await written()).toStrictEqual({ rows: 0, history: 0, audits: 0 });
  });

  it('Scenario: Reset to the seeded reason — source default, effective the write-off reason', async () => {
    await clean();
    expect((await put('E001', { value: ENTRY_ERROR })).status).toBe(200);
    const res = await reset('E001');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ source: 'default', effective: REFUND_DAMAGED_REASON_ID });
    expect(
      await s.prisma.audit_events.count({
        where: { action: 'settings.reset', after_data: { path: ['key'], equals: KEY } },
      }),
    ).toBe(1);
  });

  it('Scenario: Reset while the seeded reason is disabled — 400 reason_inactive, the key stays on Entry error', async () => {
    await clean();
    expect((await put('E001', { value: ENTRY_ERROR })).status).toBe(200);
    await setStatus(REFUND_DAMAGED_REASON_ID, 0);
    const res = await reset('E001');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'value', code: 'reason_inactive' }],
    });
    expect(await item()).toMatchObject({ effective: ENTRY_ERROR, company_value: ENTRY_ERROR });
  });

  it('the same ACTIVE reason again is a no-op: 200, no second history row, no second audit row', async () => {
    await clean();
    expect((await put('E001', { value: DAMAGED })).status).toBe(200);
    expect((await put('E001', { value: DAMAGED })).status).toBe(200);
    expect(await written()).toStrictEqual({ rows: 1, history: 1, audits: 1 });
  });

  it('Scenario: A reason disabled while the write waits — the row lock is held FOR SHARE until the value is stored', async () => {
    await clean();
    // One connection holds the reason row FOR UPDATE (what a disable does) and has not committed; the
    // setting write must wait on it, then see the reason INACTIVE and refuse.
    let pending: Promise<{ status: number; body: Record<string, unknown> }> | undefined;
    await s.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_adjustment_reasons WHERE id = ${ENTRY_ERROR}::uuid FOR UPDATE`;
      pending = put('E001', { value: ENTRY_ERROR }).then((res) => ({
        status: res.status,
        body: res.body as Record<string, unknown>,
      }));
      await new Promise((done) => setTimeout(done, 400));
      await tx.$executeRaw`UPDATE stock_adjustment_reasons SET status = 0 WHERE id = ${ENTRY_ERROR}::uuid`;
    });
    const res = await pending;
    expect(res?.status).toBe(400);
    expect(res?.body).toMatchObject({ errors: [{ field: 'value', code: 'reason_inactive' }] });
    expect(await written()).toStrictEqual({ rows: 0, history: 0, audits: 0 });
  });
});
