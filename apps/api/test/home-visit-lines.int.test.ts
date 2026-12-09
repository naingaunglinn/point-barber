import { randomUUID } from 'node:crypto';

import {
  ErrorCode,
  LocationType,
  SaleStatus,
  VisitStatus,
  saleSchema,
  visitSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { homeAllowed } from './builders/home-service.js';
import { homeVisit } from './builders/home-visit.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-home-service-visits tasks 3.1 – 3.2 and 3.5 – 3.8 — visits spec "A HOME visit prices its services at the HOME
// location", "A HOME sale is paid and finished with the fee inside its total, and a fee alone cannot complete a
// visit" and "The fee line is shown last on the sale and printed on the receipt in English" (P4-RULE-05 / 06 / 09 /
// 10 / 11 · P2-RULE-03 · D-SVC-06 · AD-RCPT-01 #5). The visit is a HOME walk-in built by `homeVisit` through the production HOME START. Monday 05/Oct/2026 at B3; Ko Aung's
// own Haircut is 10,000, B3's shop price 8,000, the fee 6,000.
const { branches, services } = FIXTURE_IDS;
const AUNG = 'E004';
const MIN = 'E005';
const at = (local: string) => s.clock?.set(new Date(`2026-10-05T${local}+06:30`));

let s: SeededApp;
let api: WalkinHttp;
let prisma: PrismaService;
let cash: string;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T09:00:00+06:30'));
  api = walkinHttp(s);
  prisma = s.app.get(PrismaService);
  cash = (await prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  // Every HOME line needs the performer's `home_allowed` (P4-RULE-04 · P2-RULE-06): Ko Aung's Haircut, spec-fixtures §10.5.
  await homeAllowed(s, 'E004', 'HAIRCUT');
});
afterAll(() => s.close());

const haircut = { line_type: 1, service_id: services.HAIRCUT };
const sale = async (saleId: string) => {
  const res = await api.get(AUNG, `/sales/${saleId}`);
  expect(res.status).toBe(200);
  return saleSchema.parse(res.body);
};
const unitPrices = async (saleId: string) =>
  (await sale(saleId)).items.map((item) => [item.line_type, item.unit_price_amount]);

describe('A HOME visit prices its services at the HOME location (R5 · P4-RULE-05)', () => {
  it('Scenario: No Home row — the shop price is used, 8,000, and the subtotal is 14,000', async () => {
    at('09:10:00');
    const visit = await homeVisit(s, api, AUNG);
    const added = await api.post(AUNG, `/sales/${visit.sale.id}/items`, haircut);
    expect(added.status).toBe(200);
    // The fee line is shown last (R13), so the Haircut is listed first.
    expect(await unitPrices(visit.sale.id)).toStrictEqual([
      [1, 8000],
      [3, 6000],
    ]);
    expect((await sale(visit.sale.id)).subtotal_amount).toBe(14_000);
  });

  /** Runs `work` with one open-ended Home row of Haircut at B3, and removes the row again. */
  async function withHomeRow(from: string, amount: bigint, work: () => Promise<void>) {
    const id = randomUUID();
    await prisma.service_prices.create({
      data: {
        id,
        branch_id: branches.B3,
        service_id: services.HAIRCUT,
        location_type: LocationType.HOME,
        price_amount: amount,
        effective_from: new Date(`${from}T00:00:00Z`),
      },
    });
    try {
      await work();
    } finally {
      // hard-delete: CG-TEST-09 — puts the fixture prices back for the next test
      await prisma.service_prices.delete({ where: { id } });
    }
  }

  it('Scenario: A Home row exists — 12,000 from 2026-10-01, the subtotal is 18,000', async () => {
    at('09:20:00');
    await withHomeRow('2026-10-01', 12_000n, async () => {
      const visit = await homeVisit(s, api, AUNG);
      await api.post(AUNG, `/sales/${visit.sale.id}/items`, haircut);
      expect(await unitPrices(visit.sale.id)).toStrictEqual([
        [1, 12_000],
        [3, 6000],
      ]);
      expect((await sale(visit.sale.id)).subtotal_amount).toBe(18_000);
    });
  });

  it('Scenario: A Home row that starts tomorrow is ignored — 8,000', async () => {
    at('09:25:00');
    await withHomeRow('2026-10-06', 12_000n, async () => {
      const visit = await homeVisit(s, api, AUNG);
      await api.post(AUNG, `/sales/${visit.sale.id}/items`, haircut);
      expect((await unitPrices(visit.sale.id))[0]).toStrictEqual([1, 8000]);
    });
  });

  it('Scenario: The shop visit is unchanged — Ko Aung 10,000 and no fee line', async () => {
    at('09:30:00');
    const visit = await api.start(AUNG, []);
    await api.post(AUNG, `/sales/${visit.sale.id}/items`, haircut);
    expect(await unitPrices(visit.sale.id)).toStrictEqual([[1, 10_000]]);
  });
});

describe('A HOME sale is paid and finished with the fee inside its total (R12 · P4-RULE-06 / 09 / 10 / 11)', () => {
  it('Scenario: Cash for the whole home visit — 14,000, receipt B3-2026-OCT-00001', async () => {
    at('13:00:00');
    const visit = await homeVisit(s, api, AUNG);
    await api.post(AUNG, `/sales/${visit.sale.id}/items`, haircut);
    at('13:40:00');
    await api.complete(AUNG, visit.id);
    at('13:41:00');
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 14_000 });
    at('13:42:00');
    const done = saleSchema.parse(
      await api.finish(AUNG, visit.sale.id, { expected_total_amount: 14_000 }),
    );
    expect(done).toMatchObject({
      status: SaleStatus.FINISHED,
      total_amount: 14_000,
      paid_amount: 14_000,
      remaining_amount: 0,
      change_due_amount: 0,
      receipt_number: 'B3-2026-OCT-00001',
    });
  });

  it('Scenario: Cash for the Haircut only — 422 amount_mismatch with remaining_amount 6,000', async () => {
    at('14:00:00');
    const visit = await homeVisit(s, api, AUNG);
    await api.post(AUNG, `/sales/${visit.sale.id}/items`, haircut);
    await api.complete(AUNG, visit.id);
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 8000 });
    const res = await api.post(AUNG, `/sales/${visit.sale.id}/finish`, {
      expected_total_amount: 14_000,
    });
    expect([res.status, res.body.code, res.body.context?.remaining_amount]).toStrictEqual([
      422,
      ErrorCode.AMOUNT_MISMATCH,
      6000,
    ]);
    expect((await sale(visit.sale.id)).status).toBe(SaleStatus.OPEN);
    // Paid in full and finished, so the completed visit does not block Ko Aung's next START (D-VIS-07).
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 6000 });
    await api.finish(AUNG, visit.sale.id, { expected_total_amount: 14_000 });
  });

  it('Scenario: The fee is not a service — COMPLETE of a visit with only the fee is 422 service_required', async () => {
    at('14:30:00');
    const visit = await homeVisit(s, api, MIN);
    const res = await api.post(MIN, `/visits/${visit.id}/complete`);
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.SERVICE_REQUIRED]);
    await api.post(MIN, `/visits/${visit.id}/incomplete`, { reason: 'Test cleanup' });
  });

  it('Scenario: The customer was not at home — INCOMPLETE keeps both lines, no receipt number', async () => {
    at('15:00:00');
    const visit = await homeVisit(s, api, AUNG);
    await api.post(AUNG, `/sales/${visit.sale.id}/items`, haircut);
    at('15:30:00');
    const res = await api.post(AUNG, `/visits/${visit.id}/incomplete`, {
      reason: 'Customer not at home',
    });
    expect(res.status).toBe(200);
    expect(visitSchema.parse(res.body).status).toBe(VisitStatus.INCOMPLETE);
    const cancelled = await sale(visit.sale.id);
    expect(cancelled).toMatchObject({ status: SaleStatus.CANCELLED, receipt_number: null });
    expect(cancelled.items.map((item) => [item.line_type, item.removed_at])).toStrictEqual([
      [1, null],
      [3, null],
    ]);
  });
});

describe('The fee line is shown last and printed in English (R13 · AD-RCPT-01 #5)', () => {
  it('Scenario: The fee is last although it was written first; the receipt prints Haircut, then the fee', async () => {
    at('16:00:00');
    const visit = await homeVisit(s, api, AUNG);
    await api.post(AUNG, `/sales/${visit.sale.id}/items`, haircut);
    const stored = await prisma.sale_items.findMany({
      where: { sale_id: visit.sale.id },
      orderBy: { sort_order: 'asc' },
      select: { line_type: true },
    });
    expect(stored.map((row) => row.line_type)).toStrictEqual([3, 1]);
    expect((await sale(visit.sale.id)).items.map((item) => item.line_type)).toStrictEqual([1, 3]);
    await api.complete(AUNG, visit.id);
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 14_000 });
    await api.finish(AUNG, visit.sale.id, { expected_total_amount: 14_000 });
    const receipt = await api.get(AUNG, `/sales/${visit.sale.id}/receipt?format=json`);
    expect(receipt.status).toBe(200);
    expect(
      receipt.body.lines.map((line: Record<string, unknown>) => [
        line.description_en,
        line.quantity,
        line.unit_price_amount,
        line.amount,
      ]),
    ).toStrictEqual([
      ['Haircut', 1, 8000, 8000],
      ['Transport fee', 1, 6000, 6000],
    ]);
    expect(receipt.body).toMatchObject({ total_amount: 14_000, barbers: ['Ko Aung'] });
  });
});
