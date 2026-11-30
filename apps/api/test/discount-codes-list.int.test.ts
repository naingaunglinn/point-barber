import { SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { UNKNOWN_ID, saleAt } from './helpers/branches.js';
import { codeRow } from './helpers/discount-codes.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-discount-codes tasks 2.2 – 2.4 — discounts spec "Codes are listed with their usage, 25 to a page" and
// "One code is read by id" (P4.DSC.01 · P4.DSC.04 · API-DATA-08 · CG-PERF-02). Monday 05/Oct/2026.
const B = FIXTURE_IDS.branches;
const at = new Date('2026-10-05T09:00:00+06:30');
let t: SeededApp;
let kyawZin: { readonly cookie: string };
let hnin: { readonly cookie: string };
let ids: Record<string, string> = {};

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
  ids = {
    FB2000: await codeRow(t.prisma, {
      code: 'FB2000',
      amount: 2000,
      isPublic: true,
      name_en: '10% off',
    }),
    LUCKY1000: await codeRow(t.prisma, { code: 'LUCKY1000', amount: 1000, name_en: '10 off' }),
    OFF500: await codeRow(t.prisma, { code: 'OFF500', amount: 500, inactive: true }),
    OLD2025: await codeRow(t.prisma, {
      code: 'OLD2025',
      archivedAt: new Date('2026-10-01T09:00:00+06:30'),
    }),
    B1ONLY: await codeRow(t.prisma, { code: 'B1ONLY', branches: [B.B1] }),
    B3ONLY: await codeRow(t.prisma, { code: 'B3ONLY', branches: [B.B3] }),
    FB_3000: await codeRow(t.prisma, { code: 'FB_3000', amount: 3000 }),
  };
  // FB2000 is on two FINISHED sales, one OPEN and one CANCELLED; the OPEN and CANCELLED do not count.
  for (const status of [
    SaleStatus.FINISHED,
    SaleStatus.FINISHED,
    SaleStatus.OPEN,
    SaleStatus.CANCELLED,
  ])
    await saleAt(t.prisma, B.B3, status, at, ids.FB2000);
});
afterAll(async () => {
  await t.close();
});

const get = (query: string, caller = kyawZin) =>
  t.http.get(`/api/v1/discount-codes${query}`).set('Cookie', caller.cookie);
const codesOf = (res: { body: unknown }) =>
  (res.body as { items: { code: string }[] }).items.map((item) => item.code);

describe('add-discount-codes · discounts · Codes are listed with their usage, 25 to a page', () => {
  it('Scenario: The default list — ACTIVE, not archived, by code; no cursor, no total', async () => {
    const res = await get('');
    expect(res.status).toBe(200);
    expect(codesOf(res)).toStrictEqual(['B1ONLY', 'B3ONLY', 'FB2000', 'FB_3000', 'LUCKY1000']);
    expect(res.body).toMatchObject({ next_cursor: null, total: null });
  });

  it('Scenario: Inactive and archived rows on request', async () => {
    const res = await get('?status=0&status=1&include_archived=true');
    expect(codesOf(res)).toStrictEqual([
      'B1ONLY',
      'B3ONLY',
      'FB2000',
      'FB_3000',
      'LUCKY1000',
      'OFF500',
      'OLD2025',
    ]);
    expect(codesOf(await get('?status=0'))).toStrictEqual(['OFF500']);
    expect(codesOf(await get('?is_public=true'))).toStrictEqual(['FB2000']);
  });

  it('Scenario: Usage counts finished sales only; each item carries its members', async () => {
    const res = await get('?q=FB2000');
    const [item] = (res.body as { items: Record<string, unknown>[] }).items;
    expect(item).toMatchObject({
      id: ids.FB2000,
      used_count: 2,
      branch_ids: [],
      discount_type: 2,
      discount_amount: 2000,
      discount_percent: null,
      created_by: { user_id: FIXTURE_IDS.users.E001 },
    });
    expect(typeof item?.updated_at).toBe('string');
    expect(item?.updated_at).toMatch(/\.\d{3}\+06:30$/);
  });

  it('Scenario: A branch-scope manager reads the whole master, narrowed by branch', async () => {
    const res = await get(`?branch_id=${B.B1}`, hnin);
    expect(res.status).toBe(200);
    expect(codesOf(res)).toStrictEqual(['B1ONLY', 'FB2000', 'FB_3000', 'LUCKY1000']);
    expect(
      (res.body as { items: { code: string; branch_ids: string[] }[] }).items[0]?.branch_ids,
    ).toStrictEqual([B.B1]);
  });

  it('Scenario: Search and paging — one per page, the cursor continues', async () => {
    const first = await get('?q=fb2&limit=1');
    expect(codesOf(first)).toStrictEqual(['FB2000']);
    const cursor = (first.body as { next_cursor: string }).next_cursor;
    expect(cursor).toEqual(expect.any(String));
    const all = await get('?q=fb&limit=1');
    const next = await get(
      `?q=fb&limit=1&cursor=${(all.body as { next_cursor: string }).next_cursor}`,
    );
    expect(codesOf(all)).toStrictEqual(['FB2000']);
    expect(codesOf(next)).toStrictEqual(['FB_3000']);
    expect((await get('?q=fb&limit=2&cursor=bm90LWEtdXVpZA')).status).toBe(400);
  });

  it('Scenario: % and _ in a search are plain characters', async () => {
    expect(codesOf(await get('?q=fb_'))).toStrictEqual(['FB_3000']);
    expect(codesOf(await get('?q=10%25'))).toStrictEqual(['FB2000']);
    expect(codesOf(await get('?q=%25'))).toStrictEqual(['FB2000']);
  });

  it('Scenario: A page at the maximum and above it', async () => {
    expect((await get('?limit=100')).status).toBe(200);
    const above = await get('?limit=101');
    expect(above.status).toBe(400);
    expect(above.body).toMatchObject({ code: 'validation' });
  });
});

describe('add-discount-codes · discounts · One code is read by id', () => {
  it('Scenario: An archived code is still readable', async () => {
    const res = await get(`/${ids.OLD2025}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      code: 'OLD2025',
      status: 1,
      archived_at: '2026-10-01T09:00:00+06:30',
    });
  });

  it('Scenario: An unknown id — 404 not_found', async () => {
    for (const id of [UNKNOWN_ID, 'not-a-uuid']) {
      const res = await get(`/${id}`, hnin);
      expect(res.status, id).toBe(404);
      expect(res.body, id).toMatchObject({ code: 'not_found' });
    }
  });
});
