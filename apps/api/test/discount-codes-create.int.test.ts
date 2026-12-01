import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { UNKNOWN_ID } from './helpers/branches.js';
import { codeRow, createBody } from './helpers/discount-codes.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-discount-codes task 2.5 / 2.6 — the create requirements of the discounts spec: uppercase and unique
// for ever, one value, Myanmar dates in order, the branch set, the usage limit, the names (P4.DSC.03 ·
// P4-RULE-07 · API-IDEM-05 · CG-TEST-02). U Kyaw Zin on Monday 05/Oct/2026.
const B = FIXTURE_IDS.branches;
const ZAWGYI_NAME = 'သင္တန္းခြင့္';
let t: SeededApp;
let kyawZin: { readonly cookie: string };
let n = 0;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  kyawZin = await t.signIn('E001');
  await codeRow(t.prisma, { code: 'OLD2025', archivedAt: new Date('2026-10-01T09:00:00+06:30') });
});
afterAll(async () => {
  await t.close();
});

const post = (body: object) =>
  t.http.post('/api/v1/discount-codes').set('Cookie', kyawZin.cookie).send(body);
/** A body with a code of its own, so each case starts from a free text. */
const fresh = (extra: Record<string, unknown> = {}) => createBody({ code: `CASE${++n}`, ...extra });
const auditRows = () => t.prisma.audit_events.count({ where: { action: 'discount_code.create' } });

describe('add-discount-codes · discounts · A code is created uppercase and unique for ever', () => {
  it('Scenario: Stored uppercase, with the defaults, a Location and one audit row', async () => {
    const res = await post(createBody({ code: 'Regular10', name_en: ' Regular customer ' }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      code: 'REGULAR10',
      name_en: 'Regular customer',
      status: 1,
      is_public: false,
      once_per_customer: false,
      max_uses: null,
      used_count: 0,
      branch_ids: [],
      created_by: { user_id: FIXTURE_IDS.users.E001 },
    });
    expect(res.headers.location).toBe(`/api/v1/discount-codes/${(res.body as { id: string }).id}`);
    expect(await auditRows()).toBe(1);
    expect(
      await t.prisma.discount_codes.findFirstOrThrow({ where: { code: 'REGULAR10' } }),
    ).toMatchObject({ created_by_user_id: FIXTURE_IDS.users.E001 });
  });

  it('Scenario: The same letters in another case, an archived text and a double submit — 409', async () => {
    const before = await auditRows();
    for (const code of ['regular10', 'OLD2025']) {
      const res = await post(createBody({ code }));
      expect(res.status, code).toBe(409);
      expect(res.body, code).toMatchObject({ code: 'already_exists' });
    }
    expect((await post(fresh({ code: 'TWICE10' }))).status).toBe(201);
    expect((await post(fresh({ code: 'TWICE10' }))).status).toBe(409);
    expect(await auditRows()).toBe(before + 1);
    expect(await t.prisma.discount_codes.count({ where: { code: 'REGULAR10' } })).toBe(1);
  });

  it('Scenario: The length limits — 1 / 2 / 40 / 41 characters and a space', async () => {
    const statuses: number[] = [];
    for (const code of ['A', 'AB', 'C'.repeat(40), 'D'.repeat(41), 'AB 12'])
      statuses.push((await post(createBody({ code }))).status);
    expect(statuses).toStrictEqual([400, 201, 201, 400, 400]);
    const bad = await post(createBody({ code: 'AB 12' }));
    expect(bad.body).toMatchObject({ code: 'validation', errors: [{ field: 'code' }] });
  });
});

describe('add-discount-codes · discounts · A code holds one value', () => {
  it.each([
    ['percent 0', { discount_percent: 0 }, 400, 'discount_percent'],
    ['percent 1', { discount_percent: 1 }, 201, undefined],
    ['percent 100', { discount_percent: 100 }, 201, undefined],
    ['percent 101', { discount_percent: 101 }, 400, 'discount_percent'],
    [
      'amount 0',
      { discount_type: 2, discount_percent: null, discount_amount: 0 },
      400,
      'discount_amount',
    ],
    ['amount 1', { discount_type: 2, discount_percent: null, discount_amount: 1 }, 201, undefined],
    [
      'amount 2000.5',
      { discount_type: 2, discount_percent: null, discount_amount: 2000.5 },
      400,
      'discount_amount',
    ],
    [
      'both members',
      { discount_type: 2, discount_amount: 2000, discount_percent: 10 },
      400,
      'discount_percent',
    ],
    [
      'the wrong member',
      { discount_type: 1, discount_percent: null, discount_amount: 2000 },
      400,
      'discount_percent',
    ],
  ])('Scenario: %s', async (_name, extra, status, field) => {
    const res = await post(fresh(extra));
    expect(res.status).toBe(status);
    if (field !== undefined) expect(res.body).toMatchObject({ errors: [{ field }] });
  });

  it('Scenario: The stored amount is whole kyats', async () => {
    const res = await post(
      fresh({ discount_type: 2, discount_percent: null, discount_amount: 2000 }),
    );
    expect(res.body).toMatchObject({
      discount_type: 2,
      discount_amount: 2000,
      discount_percent: null,
    });
  });
});

describe('add-discount-codes · discounts · Dates, branches, limit and names', () => {
  it.each([
    ['one day', { valid_from: '2026-10-05', valid_to: '2026-10-05' }, 201, undefined],
    [
      'ends before it starts',
      { valid_from: '2026-10-05', valid_to: '2026-10-04' },
      400,
      'valid_to',
    ],
    ['a timestamp', { valid_from: '2026-10-05T00:00:00+06:30' }, 400, 'valid_from'],
    ['max_uses 0', { max_uses: 0 }, 400, 'max_uses'],
    ['max_uses 1', { max_uses: 1 }, 201, undefined],
    ['max_uses null', { max_uses: null }, 201, undefined],
    ['name 150', { name_mm: 'မ'.repeat(150) }, 201, undefined],
    ['name 151', { name_mm: 'မ'.repeat(151) }, 400, 'name_mm'],
    ['name blank', { name_mm: '   ' }, 400, 'name_mm'],
    ['all branches with a list', { branch_ids: [B.B3] }, 400, 'branch_ids'],
    ['a repeated branch', { scope_type: 2, branch_ids: [B.B3, B.B3] }, 400, 'branch_ids'],
    ['an unknown branch', { scope_type: 2, branch_ids: [UNKNOWN_ID] }, 400, 'branch_ids'],
  ])('Scenario: %s', async (_name, extra, status, field) => {
    const before = await t.prisma.discount_codes.count();
    const res = await post(fresh(extra));
    expect(res.status).toBe(status);
    if (field !== undefined) {
      expect(res.body).toMatchObject({ errors: [{ field }] });
      expect(await t.prisma.discount_codes.count()).toBe(before);
    }
  });

  it('Scenario: One branch — the stored branch_ids are listed', async () => {
    const res = await post(fresh({ scope_type: 2, branch_ids: [B.B3] }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ scope_type: 2, branch_ids: [B.B3] });
  });

  it('Scenario: No branch listed — 422 branches_required, nothing stored, no audit row', async () => {
    const before = [await t.prisma.discount_codes.count(), await auditRows()];
    for (const extra of [{ scope_type: 2, branch_ids: [] }, { scope_type: 2 }]) {
      const res = await post(fresh(extra));
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ code: 'branches_required' });
    }
    expect([await t.prisma.discount_codes.count(), await auditRows()]).toStrictEqual(before);
  });

  it('Scenario: English left empty is null; a Zawgyi name is refused', async () => {
    const ok = await post(fresh({ name_en: '   ' }));
    expect(ok.body).toMatchObject({ name_en: null });
    const before = await t.prisma.discount_codes.count();
    const zawgyi = await post(fresh({ name_mm: ZAWGYI_NAME }));
    expect(zawgyi.status).toBe(400);
    expect(zawgyi.body).toMatchObject({ code: 'zawgyi_text', errors: [{ field: 'name_mm' }] });
    expect(await t.prisma.discount_codes.count()).toBe(before);
  });
});
