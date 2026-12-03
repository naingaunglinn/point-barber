import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { clearShifts, openAttendance, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 4.4 — the MODIFIED visits requirement "Was it saved?" (P4.REQ.01 · AD-NET-02 ·
// API-IDEM-02): a usage or a manual adjustment saved with a key is found by `GET /v1/me/requests/{key}` as a
// `stock_movement`, only by the user who saved it. Monday 05/Oct/2026 10:00 AM MMT; Ko Aung clocked in at B3.
const { branches, products, employees, stockAdjustmentReasons } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');

let s: SeededApp;
let aung: { cookie: string };
let min: { cookie: string };
let hnin: { cookie: string };

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  await openAttendance(s.prisma, {
    employee: employees.E004,
    branch: branches.B3,
    since: new Date('2026-10-05T09:02:00+06:30'),
  });
  [aung, min, hnin] = await Promise.all([s.signIn('E004'), s.signIn('E005'), s.signIn('E002')]);
}, 60_000);
afterAll(() => s.close());

const lookup = (caller: { cookie: string }, key: string) =>
  s.http.get(`/api/v1/me/requests/${key}`).set('Cookie', caller.cookie);

describe('add-stock-levels-usage · visits · "Was it saved?" is answered by the client request id', () => {
  it('Scenario: A usage tap was saved — 200 stock_movement; another user’s key is 404', async () => {
    const key = randomUUID();
    const saved = await s.http
      .post('/api/v1/stock-usages')
      .set('Cookie', aung.cookie)
      .set('Idempotency-Key', key)
      .send({ product_id: products.SHAMPOO });
    expect(saved.status).toBe(201);
    const found = await lookup(aung, key);
    expect(found.status).toBe(200);
    expect(found.body).toStrictEqual({
      client_request_id: key,
      resource_type: 'stock_movement',
      id: saved.body.movement.id,
      sale_id: null,
      visit_id: null,
    });
    expect((await lookup(min, key)).status).toBe(404);
  });

  it('Scenario: A manual adjustment is found by its manager; a key nobody used is 404', async () => {
    const key = randomUUID();
    const saved = await s.http
      .post('/api/v1/stock-adjustments')
      .set('Cookie', hnin.cookie)
      .set('Idempotency-Key', key)
      .send({
        branch_id: branches.B3,
        product_id: products.SHAMPOO,
        quantity_delta: 5,
        reason_id: stockAdjustmentReasons.ENTRY_ERROR,
      });
    expect(saved.status).toBe(201);
    const found = await lookup(hnin, key);
    expect(found.body).toMatchObject({
      resource_type: 'stock_movement',
      id: saved.body.movement.id,
    });
    expect((await lookup(aung, key)).status).toBe(404);
    expect((await lookup(aung, randomUUID())).status).toBe(404);
  });
});
