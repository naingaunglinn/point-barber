import { SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { saleAt } from './helpers/branches.js';
import { codeRow } from './helpers/discount-codes.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-discount-codes task 2.12 — "The checkout list shows internal codes valid on the date at the branch"
// (P4.DSC.02 · P4-RULE-07 · P4-RULE-20 · API-PERM-03 · CG-PERF-02). Ko Aung (Barber · B3) on Monday
// 05/Oct/2026.
const B = FIXTURE_IDS.branches;
const at = new Date('2026-10-05T09:00:00+06:30');
let t: SeededApp;
let aung: { readonly cookie: string };
let lucky = '';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  aung = await t.signIn('E004');
  await codeRow(t.prisma, { code: 'REGULAR10' });
  await codeRow(t.prisma, { code: 'B3ONLY', branches: [B.B3] });
  await codeRow(t.prisma, { code: 'B1ONLY', branches: [B.B1] });
  await codeRow(t.prisma, { code: 'FB2000', amount: 2000, isPublic: true });
  await codeRow(t.prisma, { code: 'EXPIRED500', validTo: '2026-10-04' });
  await codeRow(t.prisma, { code: 'NEXT500', validFrom: '2026-10-06' });
  await codeRow(t.prisma, { code: 'OFF500', inactive: true });
  await codeRow(t.prisma, { code: 'OLD2025', archivedAt: at });
  await codeRow(t.prisma, { code: 'ENDS1005', validTo: '2026-10-05' });
  await codeRow(t.prisma, { code: 'STARTS1005', validFrom: '2026-10-05' });
  lucky = await codeRow(t.prisma, { code: 'LUCKY1000', amount: 1000, maxUses: 1 });
  await saleAt(t.prisma, B.B3, SaleStatus.FINISHED, at, lucky);
});
afterAll(async () => {
  await t.close();
});

const available = (query: string) =>
  t.http.get(`/api/v1/discount-codes/available${query}`).set('Cookie', aung.cookie);
const codes = (res: { body: unknown }) =>
  (res.body as { items: { code: string }[] }).items.map((item) => item.code);

describe('add-discount-codes · discounts · The checkout list', () => {
  it("Scenario: Ko Aung's list at B3 — internal, valid, in scope, in order of code", async () => {
    const res = await available(`?branch_id=${B.B3}`);
    expect(res.status).toBe(200);
    expect(codes(res)).toStrictEqual(['B3ONLY', 'ENDS1005', 'REGULAR10', 'STARTS1005']);
    expect((res.body as { items: object[] }).items[0]).toStrictEqual({
      id: expect.any(String),
      code: 'B3ONLY',
      name_mm: 'B3ONLY မြန်မာ',
      name_en: null,
      discount_type: 1,
      discount_percent: 10,
      discount_amount: null,
      once_per_customer: false,
      valid_to: null,
    });
  });

  it('Scenario: The date boundaries and a late entry', async () => {
    const day = async (date: string) => codes(await available(`?branch_id=${B.B3}&date=${date}`));
    expect(await day('2026-10-05')).toStrictEqual([
      'B3ONLY',
      'ENDS1005',
      'REGULAR10',
      'STARTS1005',
    ]);
    expect(await day('2026-10-06')).toStrictEqual(['B3ONLY', 'NEXT500', 'REGULAR10', 'STARTS1005']);
    expect(await day('2026-10-04')).toStrictEqual([
      'B3ONLY',
      'ENDS1005',
      'EXPIRED500',
      'REGULAR10',
    ]);
  });

  it('Scenario: An exhausted code is not listed until its limit allows another use', async () => {
    expect(codes(await available(`?branch_id=${B.B3}`))).not.toContain('LUCKY1000');
    await t.prisma.discount_codes.update({ where: { id: lucky }, data: { max_uses: 2 } });
    expect(codes(await available(`?branch_id=${B.B3}`))).toContain('LUCKY1000');
  });

  it("Scenario: Another branch's list — Ko Aung (B3) asks for B1 and gets none", async () => {
    const res = await available(`?branch_id=${B.B1}`);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [] });
  });

  it('Scenario: A bad query — 400; signed out — 401', async () => {
    expect((await available('')).status).toBe(400);
    expect((await available(`?branch_id=${B.B3}&date=2026-10-05T00:00:00Z`)).status).toBe(400);
    expect((await t.http.get(`/api/v1/discount-codes/available?branch_id=${B.B3}`)).status).toBe(
      401,
    );
  });
});
