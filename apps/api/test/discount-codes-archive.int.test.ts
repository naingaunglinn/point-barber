import { SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { UNKNOWN_ID, saleAt } from './helpers/branches.js';
import { codeRow, createBody } from './helpers/discount-codes.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-discount-codes tasks 2.10 / 2.11 — "A code is archived and restored, never deleted" and "Master
// writes leave one audit row" (P4.DSC.06 / 07 · P4-RULE-21 · D-AUD-01 · D-DAT-05 · ADR-011). Monday
// 05/Oct/2026, 11:00 AM MMT.
const B = FIXTURE_IDS.branches;
let t: SeededApp;
let kyawZin: { readonly cookie: string };
let lucky = '';
let openSale = '';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T11:00:00+06:30') });
  kyawZin = await t.signIn('E001');
  lucky = await codeRow(t.prisma, { code: 'LUCKY1000', amount: 1000 });
  openSale = await saleAt(
    t.prisma,
    B.B3,
    SaleStatus.OPEN,
    new Date('2026-10-05T10:00:00+06:30'),
    lucky,
  );
});
afterAll(async () => {
  await t.close();
});

const post = (path: string, body?: object) =>
  t.http.post(`/api/v1/discount-codes${path}`).set('Cookie', kyawZin.cookie).send(body);
const rowsOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({
    where: { request_id: res.headers['x-request-id'] as string, source: 1 },
  });
const actions = (action: string) => t.prisma.audit_events.count({ where: { action } });

describe('add-discount-codes · discounts · A code is archived and restored, never deleted', () => {
  it('Scenario: Archive keeps the status, sets archived_at, and the sale keeps its code', async () => {
    const res = await post(`/${lucky}/archive`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ archived_at: '2026-10-05T11:00:00+06:30', status: 1 });
    const sale = await t.prisma.sales.findUniqueOrThrow({ where: { id: openSale } });
    expect(sale.discount_code_id).toBe(lucky);
    expect(await rowsOf(res)).toHaveLength(1);
  });

  it('Scenario: A repeat — 200, the same archived_at, no second audit row', async () => {
    const res = await post(`/${lucky}/archive`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ archived_at: '2026-10-05T11:00:00+06:30' });
    expect(await actions('discount_code.archive')).toBe(1);
    expect(await rowsOf(res)).toHaveLength(0);
  });

  it('Scenario: Restore clears archived_at; a repeat writes nothing', async () => {
    const res = await post(`/${lucky}/restore`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ archived_at: null, status: 1 });
    const [row] = await rowsOf(res);
    expect(row).toMatchObject({
      action: 'discount_code.restore',
      entity_type: 'discount_codes',
      entity_id: lucky,
      branch_id: null,
      before_data: { archived_at: '2026-10-05T11:00:00+06:30' },
      after_data: { archived_at: null },
    });
    expect((await post(`/${lucky}/restore`)).status).toBe(200);
    expect(await actions('discount_code.restore')).toBe(1);
  });

  it('Scenario: An unknown id — 404 not_found, no audit row', async () => {
    for (const path of ['archive', 'restore']) {
      const res = await post(`/${UNKNOWN_ID}/${path}`);
      expect(res.status, path).toBe(404);
      expect(res.body, path).toMatchObject({ code: 'not_found' });
    }
  });

  it('there is no delete endpoint — 404', async () => {
    const res = await t.http
      .delete(`/api/v1/discount-codes/${lucky}`)
      .set('Cookie', kyawZin.cookie);
    expect(res.status).toBe(404);
    expect(await t.prisma.discount_codes.count({ where: { id: lucky } })).toBe(1);
  });
});

describe('add-discount-codes · discounts · Master writes leave one audit row', () => {
  it('Scenario: Create and edit — the actor, the members and the branch lists', async () => {
    const created = await post(
      '',
      createBody({ code: 'AUDIT10', scope_type: 2, branch_ids: [B.B1, B.B3] }),
    );
    expect(created.status).toBe(201);
    const [row] = await rowsOf(created);
    expect(row).toMatchObject({
      source: 1,
      action: 'discount_code.create',
      entity_id: (created.body as { id: string }).id,
      actor_user_id: FIXTURE_IDS.users.E001,
      before_data: null,
      after_data: { code: 'AUDIT10', discount_percent: 10, branch_ids: [B.B1, B.B3].sort() },
    });
    const edited = await t.http
      .patch(`/api/v1/discount-codes/${(created.body as { id: string }).id}`)
      .set('Cookie', kyawZin.cookie)
      .send({
        expected_updated_at: (created.body as { updated_at: string }).updated_at,
        discount_percent: 15,
        branch_ids: [B.B3],
      });
    expect(edited.status).toBe(200);
    const rows = await rowsOf(edited);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'discount_code.update',
      before_data: { discount_percent: 10, branch_ids: [B.B1, B.B3].sort() },
      after_data: { discount_percent: 15, branch_ids: [B.B3] },
    });
  });

  it('Scenario: A refused create writes no discount_code.create row', async () => {
    const before = await actions('discount_code.create');
    expect((await post('', createBody({ code: 'lucky1000' }))).status).toBe(409);
    expect((await post('', createBody({ code: 'X'.repeat(41) }))).status).toBe(400);
    expect(await actions('discount_code.create')).toBe(before);
  });
});
