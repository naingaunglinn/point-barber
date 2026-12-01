import { REFUND_DAMAGED_REASON_ID } from '@point/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { CodeTables } from '../src/modules/platform/index.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-product-lines task 1.2 — inventory spec "The refund write-off reason is seeded in every environment"
// (PL3 ★ · P6-RULE-07 · P6-RULE-16 · Part 6 §13 · D-STK-05 · design D3): the base-seed step `stock adjustment
// reasons` (35) on a fresh database, on a database that already has reasons, after an admin's rename, and
// when another reason already holds the name. No fixture module runs here.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;

beforeEach(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url });
  prisma = t.app.get(PrismaService);
});
afterEach(async () => {
  await t.close();
  await db.drop();
});

const NAME_MM = 'ပျက်စီး — customer ပြန်ပေး';
const NAME_EN = 'Damaged — customer return';
const SKIPPED = 'stock.write_off_reason_seed_skipped';
/** One run of the base seed — what every API start does (`sync.code_tables`). */
const start = () => t.app.get(CodeTables).runAll();
const reasons = async () =>
  (await prisma.stock_adjustment_reasons.findMany({ orderBy: [{ sort_order: 'asc' }] })).map(
    (r) => [r.id, r.name_mm, r.name_en, r.sort_order, r.status],
  );
const skippedLines = () => t.logs.filter((line) => line.msg === SKIPPED);
const insertReason = async (id: string, nameMm: string, sortOrder: number) => {
  const company = await prisma.companies.findFirstOrThrow();
  await prisma.stock_adjustment_reasons.create({
    data: { id, company_id: company.id, name_mm: nameMm, sort_order: sortOrder },
  });
};
const OTHER = (n: number) => `0199a3f2-0000-7000-8014-00000000010${String(n)}`;

describe('add-product-lines · inventory · The refund write-off reason is seeded in every environment', () => {
  it('Scenario: A fresh database — one reason, sort_order 1, ACTIVE, the fixed id', async () => {
    await start();
    expect(await reasons()).toStrictEqual([[REFUND_DAMAGED_REASON_ID, NAME_MM, NAME_EN, 1, 1]]);
    const company = await prisma.companies.findFirstOrThrow();
    const row = await prisma.stock_adjustment_reasons.findFirstOrThrow();
    expect(row.company_id).toBe(company.id);
    expect(skippedLines()).toHaveLength(0);
  });

  it('Scenario: A database that already has reasons — sort_order = 5 + 1', async () => {
    await start();
    // hard-delete: CG-TEST-09 — test setup empties the seeded reasons so the start runs on a known table
    await prisma.stock_adjustment_reasons.deleteMany();
    for (const n of [1, 2, 3, 4, 5]) await insertReason(OTHER(n), `reason ${String(n)}`, n);
    await start();
    const rows = await reasons();
    expect(rows).toHaveLength(6);
    expect(rows.find((row) => row[0] === REFUND_DAMAGED_REASON_ID)?.[3]).toBe(6);
  });

  it('a second start writes nothing', async () => {
    await start();
    const before = await prisma.stock_adjustment_reasons.findMany();
    await start();
    await start();
    expect(await prisma.stock_adjustment_reasons.findMany()).toStrictEqual(before);
    expect(
      await prisma.audit_events.count({ where: { entity_type: 'stock_adjustment_reasons' } }),
    ).toBe(0);
    expect(await prisma.settings.count()).toBe(0);
  });

  it('Scenario: A renamed reason survives a restart — its name and status are kept, still one row', async () => {
    await start();
    await prisma.stock_adjustment_reasons.update({
      where: { id: REFUND_DAMAGED_REASON_ID },
      data: { name_en: 'Damaged return', status: 0, sort_order: 9 },
    });
    await start();
    const rows = await prisma.stock_adjustment_reasons.findMany({
      where: { id: REFUND_DAMAGED_REASON_ID },
    });
    expect(rows.map((r) => [r.name_en, r.status, r.sort_order])).toStrictEqual([
      ['Damaged return', 0, 9],
    ]);
  });

  it('Scenario: The name is already taken — the start succeeds, nothing is inserted, one error line', async () => {
    await start();
    // hard-delete: CG-TEST-09 — test setup empties the seeded reasons so the start runs on a known table
    await prisma.stock_adjustment_reasons.deleteMany();
    await insertReason(OTHER(7), NAME_MM, 1);
    await start();
    expect(await reasons()).toStrictEqual([[OTHER(7), NAME_MM, null, 1, 1]]);
    const lines = skippedLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 50, reason_id: OTHER(7) });
    // The reason's text is never logged (CG-OBS-03).
    expect(JSON.stringify(lines[0])).not.toContain(NAME_MM);
  });
});
