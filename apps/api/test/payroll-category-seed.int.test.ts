import { AuditSource, PayrollLineKind, PayrollSystemCode } from '@point/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { uniqueViolationIndex } from '../src/common/database/errors.js';
import { PrismaService } from '../src/common/database/prisma.service.js';
import { CodeTables } from '../src/modules/platform/index.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-salaries-pay-tab task 4.1 — spec "The eight system payroll categories are seeded and listed with the
// custom ones", scenarios "A fresh database" and "The sync runs twice" (F-P5-03 · D-PAYR-03 · design D8 ·
// proposal reading 13): the base-seed step `payroll categories` (after the payment methods) inserts the
// eight system rows — codes 1 – 8, kinds 1, 1, 2 × 6, `sort_order` = code, ACTIVE — and never changes one.
// The names were confirmed by Dev 2 on 07/Dec/2026. No fixture module runs here.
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

/** One run of the base seed — what every API start does (`sync.code_tables`). */
const start = () => t.app.get(CodeTables).runAll();
const categories = () =>
  prisma.payroll_line_categories.findMany({
    orderBy: { sort_order: 'asc' },
    select: {
      system_code: true,
      name_mm: true,
      name_en: true,
      kind: true,
      sort_order: true,
      status: true,
      archived_at: true,
    },
  });
const createRows = () =>
  prisma.audit_events.findMany({ where: { action: 'payroll_category.create' } });

const { EARNING, DEDUCTION } = PayrollLineKind;
const row = (system_code: number, kind: number, name_mm: string, name_en: string) => ({
  system_code,
  name_mm,
  name_en,
  kind,
  sort_order: system_code,
  status: 1,
  archived_at: null,
});

describe('add-salaries-pay-tab · commission-payroll · The eight system payroll categories are seeded', () => {
  it('Scenario: A fresh database — the eight system rows, codes 1 – 8, EARNING first, ACTIVE', async () => {
    await start();
    expect(await categories()).toStrictEqual([
      row(PayrollSystemCode.BASIC, EARNING, 'အခြေခံလစာ', 'Basic salary'),
      row(PayrollSystemCode.COMMISSION, EARNING, 'ကော်မရှင်', 'Commission'),
      row(
        PayrollSystemCode.COMMISSION_REVERSAL,
        DEDUCTION,
        'ကော်မရှင် ပြန်နုတ်',
        'Commission reversal',
      ),
      row(PayrollSystemCode.LATE, DEDUCTION, 'နောက်ကျ', 'Late'),
      row(PayrollSystemCode.ABSENT, DEDUCTION, 'ပျက်ကွက်', 'Absent'),
      row(PayrollSystemCode.UNPAID_LEAVE, DEDUCTION, 'လစာမဲ့ ခွင့်', 'Unpaid leave'),
      row(
        PayrollSystemCode.ADVANCE_REPAYMENT,
        DEDUCTION,
        'ကြိုတင်ငွေ ပြန်ဆပ်',
        'Advance repayment',
      ),
      row(PayrollSystemCode.LOAN_REPAYMENT, DEDUCTION, 'ချေးငွေ ပြန်ဆပ်', 'Loan repayment'),
    ]);
  });

  it('writes one SYSTEM_JOB audit row per created category, no branch, none on a second run', async () => {
    await start();
    await start();
    const audit = await createRows();
    const codeOf = new Map(
      (await prisma.payroll_line_categories.findMany()).map((c) => [c.id, c.system_code]),
    );
    // All eight rows are written in one transaction, so neither the time nor the UUIDv7 id orders them.
    expect(audit.map((e) => codeOf.get(e.entity_id ?? '')).sort()).toStrictEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    for (const e of audit) {
      expect(e).toMatchObject({
        source: AuditSource.SYSTEM_JOB,
        entity_type: 'payroll_line_categories',
        branch_id: null,
        actor_user_id: null,
      });
    }
  });

  it('Scenario: The sync runs twice — after the Admin renamed a system row, the name stays and 8 rows remain', async () => {
    await start();
    const first = await prisma.payroll_line_categories.findMany({ orderBy: { id: 'asc' } });
    await prisma.payroll_line_categories.updateMany({
      where: { system_code: PayrollSystemCode.BASIC },
      data: { name_mm: 'လစာ', name_en: 'Salary' },
    });
    await start();
    const second = await prisma.payroll_line_categories.findMany({ orderBy: { id: 'asc' } });
    expect(second).toHaveLength(8);
    expect(second.map((c) => c.id)).toStrictEqual(first.map((c) => c.id));
    expect(second.find((c) => c.system_code === PayrollSystemCode.BASIC)).toMatchObject({
      name_mm: 'လစာ',
      name_en: 'Salary',
    });
    expect(await createRows()).toHaveLength(8);
  });

  it('the unique index payroll_line_categories_system_uq refuses a second row of a code', async () => {
    await start();
    const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
    const at = new Date('2026-10-05T10:00:00+06:30');
    const error: unknown = await prisma.$executeRaw`
        INSERT INTO payroll_line_categories
          (id, company_id, name_mm, kind, system_code, sort_order, status, created_at, updated_at)
        VALUES (gen_random_uuid(), ${company.id}::uuid, 'Basic again', 1, 1, 9, 1, ${at}, ${at})`.then(
      () => null,
      (e: unknown) => e,
    );
    expect(uniqueViolationIndex(error)).toBe('payroll_line_categories_system_uq');
    expect(
      await prisma.payroll_line_categories.count({
        where: { system_code: PayrollSystemCode.BASIC },
      }),
    ).toBe(1);
  });
});
