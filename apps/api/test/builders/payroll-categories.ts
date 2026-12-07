import { randomUUID } from 'node:crypto';

import type { PrismaService } from '../../src/common/database/prisma.service.js';

// The eight system payroll categories (F-P5-03: codes 1 – 8, kinds 1, 1, 2 × 6, `sort_order` = code) as a
// test fixture. The names are test data only: the product's own names are a text decision (brief "needs
// text"), so no test asserts one.
const SYSTEM = [
  'BASIC',
  'COMMISSION',
  'COMMISSION_REVERSAL',
  'LATE',
  'ABSENT',
  'UNPAID_LEAVE',
  'ADVANCE_REPAYMENT',
  'LOAN_REPAYMENT',
] as const;

/** Inserts the eight system rows, written at `at`; returns their ids by `system_code`. */
export async function seedSystemCategories(
  prisma: PrismaService,
  at: Date,
): Promise<Map<number, string>> {
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const ids = new Map<number, string>();
  for (const [index, name] of SYSTEM.entries()) {
    const code = index + 1;
    const id = randomUUID();
    ids.set(code, id);
    await prisma.payroll_line_categories.create({
      data: {
        id,
        company_id: company.id,
        name_mm: name,
        kind: code <= 2 ? 1 : 2,
        system_code: code,
        sort_order: code,
        status: 1,
        created_at: at,
        updated_at: at,
      },
    });
  }
  return ids;
}

/** Removes every category and puts the eight system rows back (a test file starts each case from here). */
export async function resetCategories(
  prisma: PrismaService,
  at: Date,
): Promise<Map<number, string>> {
  // hard-delete: CG-TEST-09 — clears the categories a case added (no payroll line refers to one here)
  await prisma.payroll_line_categories.deleteMany();
  return seedSystemCategories(prisma, at);
}
