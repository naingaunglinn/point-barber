import { randomUUID } from 'node:crypto';

import { SaleStatus, toMmtIsoMillis } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { UNKNOWN_ID, saleAt } from './helpers/branches.js';
import { codeRow } from './helpers/discount-codes.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-discount-codes tasks 2.7 – 2.9 and 2.11 — the edit requirements of the discounts spec: the version
// the edit was made from, the merged value, the code text after its first finished use, the branch set
// (P4.DSC.05 · API-IDEM-04 · API-IDEM-06 · P4-RULE-07 · D-DAT-05 · CG-TEST-02). Monday 05/Oct/2026.
const B = FIXTURE_IDS.branches;
const at = new Date('2026-10-05T10:00:00.123+06:30');
let t: SeededApp;
let kyawZin: { readonly cookie: string };
let ids: Record<string, string> = {};

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:30:00+06:30') });
  kyawZin = await t.signIn('E001');
  ids = {
    REGULAR10: await codeRow(t.prisma, { code: 'REGULAR10', updatedAt: at }),
    B3ONLY: await codeRow(t.prisma, { code: 'B3ONLY', branches: [B.B1, B.B3], updatedAt: at }),
    OLD2025: await codeRow(t.prisma, { code: 'OLD2025', archivedAt: at, updatedAt: at }),
    FB2000: await codeRow(t.prisma, { code: 'FB2000', amount: 2000, updatedAt: at }),
    LUCKY1000: await codeRow(t.prisma, { code: 'LUCKY1000', amount: 1000, updatedAt: at }),
  };
  await saleAt(t.prisma, B.B3, SaleStatus.FINISHED, at, ids.FB2000);
  await saleAt(t.prisma, B.B3, SaleStatus.OPEN, at, ids.LUCKY1000);
});
afterAll(async () => {
  await t.close();
});

const storedAt = async (code: string) =>
  (await t.prisma.discount_codes.findUniqueOrThrow({ where: { id: ids[code] } })).updated_at;
const patch = async (code: string, body: object, expected?: string | null) =>
  t.http
    .patch(`/api/v1/discount-codes/${ids[code]}`)
    .set('Cookie', kyawZin.cookie)
    .send({
      ...(expected === null
        ? {}
        : { expected_updated_at: expected ?? toMmtIsoMillis(await storedAt(code)) }),
      ...body,
    });
const rows = (code: string) =>
  t.prisma.audit_events.findMany({
    where: { action: 'discount_code.update', entity_id: ids[code] },
    orderBy: { occurred_at: 'asc' },
  });

describe('add-discount-codes · discounts · An edit carries the version it was made from', () => {
  it('Scenario: A normal edit — 200, a later updated_at with milliseconds, one audit row', async () => {
    const res = await patch('REGULAR10', { name_en: 'Regular customer', discount_percent: 15 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name_en: 'Regular customer', discount_percent: 15 });
    expect(new Date((res.body as { updated_at: string }).updated_at).getTime()).toBeGreaterThan(
      at.getTime(),
    );
    const [row] = await rows('REGULAR10');
    expect(row).toMatchObject({
      actor_user_id: FIXTURE_IDS.users.E001,
      before_data: { name_en: null, discount_percent: 10 },
      after_data: { name_en: 'Regular customer', discount_percent: 15 },
    });
  });

  it('Scenario: A second tab with the old value, and one millisecond off — 409 conflict', async () => {
    const stale = await patch('REGULAR10', { name_en: 'Other' }, '2026-10-05T10:00:00.123+06:30');
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'conflict' });
    const stored = await storedAt('LUCKY1000');
    const off = toMmtIsoMillis(new Date(stored.getTime() + 1));
    expect((await patch('LUCKY1000', { name_en: 'x' }, off)).status).toBe(409);
    expect((await storedAt('LUCKY1000')).getTime()).toBe(stored.getTime());
  });

  it('Scenario: expected_updated_at missing — 400 validation', async () => {
    const res = await patch('REGULAR10', { name_en: 'x' }, null);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'expected_updated_at' }] });
  });

  it('Scenario: The merged value is checked — PERCENT to AMOUNT without an amount', async () => {
    const res = await patch('B3ONLY', { discount_type: 2 });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'discount_amount' }] });
    const code = await t.prisma.discount_codes.findUniqueOrThrow({ where: { id: ids.B3ONLY } });
    expect(code).toMatchObject({ discount_type: 1, discount_percent: 10 });
  });

  it('Scenario: null clears a nullable member; an absent one stays', async () => {
    const set = await patch('LUCKY1000', { max_uses: 5, valid_to: '2026-12-31' });
    expect(set.body).toMatchObject({ max_uses: 5, valid_to: '2026-12-31' });
    const cleared = await patch('LUCKY1000', { max_uses: null });
    expect(cleared.body).toMatchObject({
      max_uses: null,
      valid_to: '2026-12-31',
      discount_amount: 1000,
    });
  });

  it('Scenario: An edit that changes nothing — 200, updated_at unchanged, no audit row', async () => {
    const before = await storedAt('B3ONLY');
    const res = await patch('B3ONLY', { name_mm: 'B3ONLY မြန်မာ', branch_ids: [B.B3, B.B1] });
    expect(res.status).toBe(200);
    expect((await storedAt('B3ONLY')).getTime()).toBe(before.getTime());
    expect(await rows('B3ONLY')).toHaveLength(0);
  });

  it('Scenario: An archived code — 404 not_found', async () => {
    const res = await patch('OLD2025', { name_en: 'x' });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found' });
  });

  it('Scenario: Changing and removing branches — the row is gone, one audit row holds both lists', async () => {
    const res = await patch('B3ONLY', { branch_ids: [B.B3] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ branch_ids: [B.B3] });
    const left = await t.prisma.discount_code_branches.findMany({
      where: { discount_code_id: ids.B3ONLY },
    });
    expect(left.map((row) => row.branch_id)).toStrictEqual([B.B3]);
    const [row] = await rows('B3ONLY');
    expect(row).toMatchObject({
      before_data: { branch_ids: [B.B1, B.B3].sort() },
      after_data: { branch_ids: [B.B3] },
    });
    const back = await patch('B3ONLY', { branch_ids: [B.B1, B.B3] });
    expect(back.body).toMatchObject({ branch_ids: [B.B1, B.B3].sort() });
  });

  it('Scenario: A branch set that is empty or unknown — 422 / 400, nothing changes', async () => {
    const empty = await patch('B3ONLY', { branch_ids: [] });
    expect(empty.status).toBe(422);
    expect(empty.body).toMatchObject({ code: 'branches_required' });
    const unknown = await patch('B3ONLY', { branch_ids: [UNKNOWN_ID] });
    expect(unknown.status).toBe(400);
  });
});

describe('add-discount-codes · discounts · The code text stops changing after its first finished use', () => {
  it('Scenario: Renaming a used code — 409 code_in_use; other members stay editable', async () => {
    const res = await patch('FB2000', { code: 'FB2500' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'code_in_use' });
    const other = await patch('FB2000', { valid_to: '2026-11-30' });
    expect(other.status).toBe(200);
    expect(other.body).toMatchObject({ code: 'FB2000', valid_to: '2026-11-30' });
  });

  it('Scenario: A name clash — 409 already_exists, the text stays', async () => {
    const res = await patch('LUCKY1000', { code: 'fb2000' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'already_exists' });
    expect((await patch('LUCKY1000', { code: 'OLD2025' })).status).toBe(409);
  });

  it('Scenario: Renaming an unused code (on one OPEN sale) — 200, stored uppercase', async () => {
    const res = await patch('LUCKY1000', { code: 'lucky1500' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code: 'LUCKY1500' });
  });

  it('Scenario: The count is read after the code lock — a FINISH that held it first wins', async () => {
    const id = ids.REGULAR10 as string;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // A transaction that holds the code row and finishes a sale with it, as FINISH does.
    const finish = t.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM discount_codes WHERE id = ${id}::uuid FOR UPDATE`;
      locked();
      await gate;
      await tx.sales.create({
        data: {
          id: randomUUID(),
          client_request_id: randomUUID(),
          branch_id: B.B3,
          status: SaleStatus.FINISHED,
          discount_code_id: id,
          receipt_number: 'T4-2026-OCT-09001',
          receipt_year: 2026,
          receipt_month: 10,
          receipt_seq: 9001,
          finished_at: at,
          finished_by_user_id: FIXTURE_IDS.users.E001,
          business_date: new Date('2026-10-05T00:00:00Z'),
        },
      });
    });
    await holding;
    const rename = patch('REGULAR10', { code: 'REGULAR11' }).then((res) => res);
    // The edit waits on the code row; the FINISH commits first, so the count it reads is 1.
    await new Promise((resolve) => setTimeout(resolve, 500));
    release();
    await finish;
    const res = await rename;
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'code_in_use' });
  });
});
