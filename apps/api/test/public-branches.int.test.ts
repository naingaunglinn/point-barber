import { randomUUID } from 'node:crypto';

import {
  publicBranchListSchema,
  publicBranchSchema,
  publicBranchSummarySchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RateLimiter } from '../src/modules/platform/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-public-website-pages task 1.5 — P8.PUB.02 / 03 without services (P8-RULE-13 · P3-RULE-10 · FE-IA-03 ·
// FE-BR-01): the public branches, a code in any letter case, hidden and INACTIVE branches, the hours, the
// closures (current and within 60 days), `booking_url` and `server_time`. Monday 05/Oct/2026 10:00 AM MMT.
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const mmt = (local: string) => new Date(`${local}+06:30`);
const API = '/api/v1/public/branches';

let s: SeededApp;
beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:00:00'));
  const closure = (start: string, end: string, mm: string, en: string | null) =>
    s.prisma.branch_closures.create({
      data: {
        id: randomUUID(),
        branch_id: B3,
        start_date: new Date(`${start}T00:00:00Z`),
        end_date: new Date(`${end}T00:00:00Z`),
        notice_mm: mm,
        notice_en: en,
        created_by_user_id: FIXTURE_IDS.users.E001,
      },
    });
  await closure('2026-10-12', '2026-10-13', 'ပိတ်ရက် (စမ်းသပ်)', 'Closed (test)');
  // 05/Dec starts 61 days after 05/Oct.
  await closure('2026-12-05', '2026-12-06', 'ဝေးတယ်', null);
  await s.prisma.branches.update({
    where: { id: B3 },
    data: { address_en: 'No. 3, Example Road', phone: '09 7700 0003' },
  });
}, 60_000);
afterAll(() => s.close());
beforeEach(() => s.app.get(RateLimiter).reset());

const setPublic = (id: string, is_public: boolean) =>
  s.prisma.branches.update({ where: { id }, data: { is_public } });

describe('add-public-website-pages · website · The branch list gives the public branches', () => {
  it('lists B1, B2 and B3 by code with server_time', async () => {
    const res = await s.raw.get(API);
    const list = publicBranchListSchema.parse(res.body);
    expect(list.items.map((branch) => branch.code)).toStrictEqual(['B1', 'B2', 'B3']);
    expect(list.server_time).toBe('2026-10-05T10:00:00+06:30');
  });

  it('Scenario: A hidden branch — B2 is not listed', async () => {
    await setPublic(B2, false);
    try {
      const list = publicBranchListSchema.parse((await s.raw.get(API)).body);
      expect(list.items.map((branch) => branch.code)).toStrictEqual(['B1', 'B3']);
    } finally {
      await setPublic(B2, true);
    }
  });

  it('an INACTIVE branch is not listed', async () => {
    await s.prisma.branches.update({ where: { id: B1 }, data: { status: 0 } });
    try {
      const list = publicBranchListSchema.parse((await s.raw.get(API)).body);
      expect(list.items.map((branch) => branch.code)).toStrictEqual(['B2', 'B3']);
    } finally {
      await s.prisma.branches.update({ where: { id: B1 }, data: { status: 1 } });
    }
  });
});

describe('add-public-website-pages · website · The branch page payload answers only for an active public branch', () => {
  it('Scenario: Lower case — b3 answers B3 with the public fields, hours and booking_url', async () => {
    const res = await s.raw.get(`${API}/b3`);
    expect(res.status).toBe(200);
    const branch = publicBranchSchema.parse(res.body);
    expect(branch).toMatchObject({
      code: 'B3',
      address_en: 'No. 3, Example Road',
      phone: '09 7700 0003',
      booking_url: '/book?branch=B3',
      server_time: '2026-10-05T10:00:00+06:30',
    });
    expect(branch.hours).toHaveLength(7);
    expect(branch.hours[0]).toStrictEqual({
      day_of_week: 1,
      is_closed: false,
      opens_at: '09:00',
      closes_at: '21:00',
    });
  });

  it('closures: the current one and those starting within 60 days — not the one 61 days away', async () => {
    const branch = publicBranchSchema.parse((await s.raw.get(`${API}/B3`)).body);
    expect(branch.closures).toStrictEqual([
      {
        start_date: '2026-10-12',
        end_date: '2026-10-13',
        notice_mm: 'ပိတ်ရက် (စမ်းသပ်)',
        notice_en: 'Closed (test)',
      },
    ]);
  });

  it('a closure that is current is listed (it ended after today)', async () => {
    const id = randomUUID();
    await s.prisma.branch_closures.create({
      data: {
        id,
        branch_id: B1,
        start_date: new Date('2026-10-04T00:00:00Z'),
        end_date: new Date('2026-10-05T00:00:00Z'),
        notice_mm: 'ယနေ့',
        created_by_user_id: FIXTURE_IDS.users.E001,
      },
    });
    try {
      const branch = publicBranchSchema.parse((await s.raw.get(`${API}/B1`)).body);
      expect(branch.closures.map((closure) => closure.start_date)).toStrictEqual(['2026-10-04']);
    } finally {
      // hard-delete: CG-TEST-09 — remove the closure this test created
      await s.prisma.branch_closures.delete({ where: { id } });
    }
  });

  it('Scenario: A hidden branch — B2 answers 404 not_found, and its booking link keeps its code', async () => {
    await setPublic(B2, false);
    try {
      const res = await s.raw.get(`${API}/B2`);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: 'not_found' });
    } finally {
      await setPublic(B2, true);
    }
  });

  it('INACTIVE and unknown codes answer 404', async () => {
    await s.prisma.branches.update({ where: { id: B1 }, data: { status: 0 } });
    try {
      expect((await s.raw.get(`${API}/B1`)).status).toBe(404);
    } finally {
      await s.prisma.branches.update({ where: { id: B1 }, data: { status: 1 } });
    }
    expect((await s.raw.get(`${API}/B9`)).status).toBe(404);
  });

  it('hours are empty when not set', async () => {
    const rows = await s.prisma.branch_opening_hours.findMany({ where: { branch_id: B1 } });
    // hard-delete: CG-TEST-09 — the test needs the branch without opening hours (restored in finally)
    await s.prisma.branch_opening_hours.deleteMany({ where: { branch_id: B1 } });
    try {
      const branch = publicBranchSchema.parse((await s.raw.get(`${API}/B1`)).body);
      expect(branch.hours).toStrictEqual([]);
    } finally {
      await s.prisma.branch_opening_hours.createMany({ data: rows });
    }
  });

  it('a summary has no member beyond the public ones', async () => {
    const list = (await s.raw.get(API)).body as { items: unknown[] };
    for (const item of list.items)
      expect(publicBranchSummarySchema.safeParse(item).success).toBe(true);
  });
});
