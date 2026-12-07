import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { FixturePerson } from '../helpers/seeded.js';

// add-salaries-pay-tab — a salary row inserted directly, so the writes and the reads can start from a known
// history (the amounts are typed by each test, never seeded — tasks.md header). Test data only.

const dayColumn = (day: string): Date => new Date(`${day}T00:00:00Z`);

export async function buildSalary(
  prisma: PrismaService,
  spec: {
    readonly employee: FixturePerson;
    readonly amount: number;
    /** `YYYY-MM-DD`. */
    readonly from: string;
    readonly to?: string | null;
    readonly note?: string | null;
    readonly archive?: { readonly reason: string };
  },
): Promise<string> {
  const id = randomUUID();
  await prisma.employee_salaries.create({
    data: {
      id,
      employee_id: FIXTURE_IDS.employees[spec.employee],
      basic_salary_amount: BigInt(spec.amount),
      effective_from: dayColumn(spec.from),
      effective_to: spec.to === undefined || spec.to === null ? null : dayColumn(spec.to),
      set_by_user_id: FIXTURE_IDS.users.E001,
      note: spec.note ?? null,
      ...(spec.archive === undefined
        ? {}
        : {
            archived_at: new Date('2026-10-05T09:30:00+06:30'),
            archived_by_user_id: FIXTURE_IDS.users.E001,
            archive_reason: spec.archive.reason,
          }),
    },
  });
  return id;
}
