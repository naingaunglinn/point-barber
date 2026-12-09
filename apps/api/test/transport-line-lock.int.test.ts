import { ErrorCode, SaleItemLineType, SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { homeAllowed } from './builders/home-service.js';
import { homeVisit } from './builders/home-visit.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-booking-visit-start task 2.10 (NV-1 = A · design D11) — the visits spec requirement "The transport fee line is
// written only by START and is never added or removed by hand" (P4-RULE-04 · P4.SAL.04 · P4.SAL.06 · D-SVC-06): remove
// on the TRANSPORT_FEE line answers 422 `transport_line_locked` for the performer and for a `visit.update` holder, after
// the 400 / 409 / 404 checks; `line_type` 3 on the add route is a 400; removing a SERVICE keeps the fee. Monday 05/Oct/2026
// 10:10 AM at B3: Ko Min's Haircut 8,000, the fee 6,000 (`homeVisit` starts the HOME walk-in through the production START).
const { services } = FIXTURE_IDS;
const MIN = 'E005';
const HNIN = 'E002';

let s: SeededApp;
let api: WalkinHttp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:10:00+06:30'));
  api = walkinHttp(s);
  // The Haircut added to the HOME visit needs the performer's `home_allowed` (P4-RULE-04).
  await homeAllowed(s, 'E005', 'HAIRCUT');
});
afterAll(() => s.close());

interface Line {
  readonly id: string;
  readonly line_type: number;
  readonly removed_at: string | null;
}
/** A HOME visit of Ko Min with a Haircut (8,000) and the fee line (6,000): 14,000. */
async function visitWithFee() {
  const visit = await homeVisit(s, api, MIN, 6_000);
  const added = await api.post(MIN, `/sales/${visit.sale.id}/items`, {
    line_type: 1,
    service_id: services.HAIRCUT,
  });
  expect(added.status).toBe(200);
  const lines = added.body.items as Line[];
  const fee = lines.find((line) => line.line_type === SaleItemLineType.TRANSPORT_FEE);
  const haircut = lines.find((line) => line.line_type === SaleItemLineType.SERVICE);
  if (fee === undefined || haircut === undefined) throw new Error('the visit lacks a line');
  expect(added.body.total_amount).toBe(14_000);
  return { saleId: visit.sale.id, fee, haircut };
}
const remove = (who: 'E002' | 'E005', saleId: string, itemId: string, reason: string) =>
  api.post(who, `/sales/${saleId}/items/${itemId}/remove`, { reason });
const feeIsActive = async (saleId: string, itemId: string) => {
  const sale = (await api.get(MIN, `/sales/${saleId}`)).body;
  const line = (sale.items as Line[]).find((item) => item.id === itemId);
  return { active: line?.removed_at === null, total: sale.total_amount as number };
};

describe('the fee line cannot be removed (P4.SAL.06 · task 2.10)', () => {
  it('Scenario: Ko Aung removes the fee line — 422 transport_line_locked, the line stays, total 14,000', async () => {
    const { saleId, fee } = await visitWithFee();
    const res = await remove(MIN, saleId, fee.id, 'Customer lives near');
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.TRANSPORT_LINE_LOCKED]);
    expect(await feeIsActive(saleId, fee.id)).toStrictEqual({ active: true, total: 14_000 });
  });

  it('Scenario: A manager cannot remove it either — Ma Hnin (visit.update at B3)', async () => {
    const { saleId, fee } = await visitWithFee();
    const res = await remove(HNIN, saleId, fee.id, 'Customer lives near');
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.TRANSPORT_LINE_LOCKED]);
    expect(await feeIsActive(saleId, fee.id)).toStrictEqual({ active: true, total: 14_000 });
  });

  it('Scenario: A blank reason is judged first — 400 reason_required', async () => {
    const { saleId, fee } = await visitWithFee();
    const res = await remove(MIN, saleId, fee.id, '  ');
    expect([res.status, res.body.code]).toStrictEqual([400, ErrorCode.REASON_REQUIRED]);
  });

  it('Scenario: Remove on a finished sale — 409 invalid_transition with correction_path refund, the line unchanged', async () => {
    const { saleId, fee } = await visitWithFee();
    await s.prisma.sales.update({
      where: { id: saleId },
      data: {
        status: SaleStatus.FINISHED,
        receipt_number: 'B3-2026-OCT-00099',
        receipt_year: 2026,
        receipt_month: 10,
        receipt_seq: 99,
        finished_at: new Date('2026-10-05T10:30:00+06:30'),
        finished_by_user_id: FIXTURE_IDS.users.E004,
        business_date: new Date('2026-10-05T00:00:00Z'),
      },
    });
    const res = await remove(MIN, saleId, fee.id, 'Customer lives near');
    expect([res.status, res.body.code]).toStrictEqual([409, ErrorCode.INVALID_TRANSITION]);
    expect(res.body.context).toMatchObject({ correction_path: 'refund' });
    expect(await feeIsActive(saleId, fee.id)).toStrictEqual({ active: true, total: 14_000 });
  });

  it('Scenario: A line of another sale is a 404, not a 422', async () => {
    const mine = await visitWithFee();
    const other = await visitWithFee();
    const res = await remove(MIN, mine.saleId, other.fee.id, 'Customer lives near');
    expect([res.status, res.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
  });

  it('Scenario: Removing the Haircut keeps the fee — 200, fee still active, total 6,000', async () => {
    const { saleId, fee, haircut } = await visitWithFee();
    const res = await remove(MIN, saleId, haircut.id, 'Added by mistake');
    expect([res.status, res.body.total_amount]).toStrictEqual([200, 6_000]);
    expect(await feeIsActive(saleId, fee.id)).toStrictEqual({ active: true, total: 6_000 });
  });
});

describe('the fee line cannot be added by hand (P4.SAL.04 · task 2.10)', () => {
  it('Scenario: line_type 3 on POST /v1/sales/{id}/items — 400 validation on line_type, the sale unchanged', async () => {
    const { saleId } = await visitWithFee();
    const res = await api.post(MIN, `/sales/${saleId}/items`, { line_type: 3 });
    expect([res.status, res.body.code]).toStrictEqual([400, ErrorCode.VALIDATION]);
    expect(res.body.errors?.[0]?.field).toBe('line_type');
    expect((await api.get(MIN, `/sales/${saleId}`)).body.total_amount).toBe(14_000);
  });
});
