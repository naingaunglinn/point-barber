import { type SaleItemLineType, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { Commission } from '../../src/modules/commission/index.js';
import { buildSaleLine } from '../builders/commission.js';
import type { SeededApp } from './seeded.js';

// add-commission-estimate — the shared steps of the estimate scenarios: a finished sale at an instant, and the
// estimate of a sale finishing at an instant (the caller's `before` is that instant, as the checkout passes it).
// A finished sale cannot lose its lines (`finished_immutable`), so the rows are never cleaned: each scenario reads
// its own employee or its own month, and no scenario adds a row to another's window.
const { branches } = FIXTURE_IDS;

/** `2027-03-05` + `10:42` → the Myanmar instant. */
export const mmt = (day: string, time = '12:00:00'): Date => new Date(`${day}T${time}+06:30`);

type Person = Parameters<typeof buildSaleLine>[1]['employee'];

/** One FINISHED service sale of `amount` by `employee` at `finishedAt` (B3 unless `branch` is given). */
export const finished = (
  t: SeededApp,
  employee: Person,
  amount: number,
  finishedAt: Date,
  more: Partial<{
    branch: string;
    branchCode: string;
    refund: number;
    discount: number;
    lineType: SaleItemLineType;
  }> = {},
) =>
  buildSaleLine(t.prisma, {
    branch: branches.B3,
    branchCode: 'B3',
    employee,
    amount,
    finishedAt,
    ...more,
  });

/** `Commission.estimate` for a sale finishing at `at`: the business date is the Myanmar date of `at`. */
export const estimateAt = (
  t: SeededApp,
  employee: Person,
  base: number,
  at: Date | null,
  more: { branch?: string; businessDate?: string } = {},
) =>
  t.app.get(Commission).estimate(t.prisma, {
    employee_id: FIXTURE_IDS.employees[employee],
    business_date: more.businessDate ?? businessDateOf(at ?? new Date()),
    base_amount: BigInt(base),
    branch_id: more.branch ?? branches.B3,
    ...(at === null ? {} : { before: at }),
  });
