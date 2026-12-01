import { UiLanguage } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Test } from 'supertest';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { SeededApp } from '../helpers/seeded.js';

// add-stock-transfers task 1.5 — the helpers of the transfer tests (design D9 · D13 · "Scenario rows"): the six
// people of the story signed in, the nine routes as functions, and `assignmentEnds`. T1 and T2 are made through
// the API (so the ledger stays complete — `sentTransfer` of builders/inventory.ts writes rows with SQL and is
// kept for the reads of #55 / #56). Test data only.

const { branches, products, employees } = FIXTURE_IDS;
export { branches, products, employees };

/** Monday 05/Oct/2026 10:00 AM MMT, the scenario clock (CG-TEST-04). */
export const NOW = new Date('2026-10-05T10:00:00+06:30');

export type Caller = { readonly cookie: string };

export interface Callers {
  readonly kyawZin: Caller;
  readonly hnin: Caller;
  readonly zaw: Caller;
  readonly aung: Caller;
  readonly min: Caller;
  readonly htet: Caller;
}

/** U Kyaw Zin (Admin), Ma Hnin (Manager B3), Ko Zaw (Manager B1), Ko Aung and Ko Min (Barbers B3), Ko Htet (Barber B1). */
export async function signInPeople(s: SeededApp): Promise<Callers> {
  // The scenarios name people in English ("Ko Min"); a name is shown in the caller's language (AD-L10N-03).
  await s.prisma.users.updateMany({
    where: { id: { in: Object.values(FIXTURE_IDS.users) } },
    data: { ui_language: UiLanguage.EN },
  });
  const [kyawZin, hnin, zaw, aung, min, htet] = await Promise.all(
    (['E001', 'E002', 'E003', 'E004', 'E005', 'E006'] as const).map((person) => s.signIn(person)),
  );
  if (!kyawZin || !hnin || !zaw || !aung || !min || !htet) throw new Error('sign-in failed');
  return { kyawZin, hnin, zaw, aung, min, htet };
}

export interface TransferClient {
  get(path: string, caller?: Caller): Test;
  post(path: string, body: object, caller?: Caller): Test;
  patch(path: string, body: object, caller?: Caller): Test;
  put(path: string, body: object, caller?: Caller): Test;
}

/** The API under `/api/v1`, with the caller's cookie. */
export function transferClient(s: SeededApp): TransferClient {
  const as = (request: Test, caller?: Caller): Test =>
    caller === undefined ? request : request.set('Cookie', caller.cookie);
  return {
    get: (path, caller) => as(s.http.get(`/api/v1${path}`), caller),
    post: (path, body, caller) => as(s.http.post(`/api/v1${path}`).send(body), caller),
    patch: (path, body, caller) => as(s.http.patch(`/api/v1${path}`).send(body), caller),
    put: (path, body, caller) => as(s.http.put(`/api/v1${path}`).send(body), caller),
  };
}

/** T1's create body: B1 → B3, receiver Ko Aung, Pomade 5, "For the weekend". */
export const t1Body = (over: Record<string, unknown> = {}) => ({
  from_branch_id: branches.B1,
  to_branch_id: branches.B3,
  receiver_type: 1,
  receiver_employee_id: employees.E004,
  notes: 'For the weekend',
  items: [{ product_id: products.POMADE, quantity_sent: 5 }],
  ...over,
});

/** T2's create body: B3 → B1, all branch staff, Shampoo 2. */
export const t2Body = (over: Record<string, unknown> = {}) => ({
  from_branch_id: branches.B3,
  to_branch_id: branches.B1,
  receiver_type: 2,
  items: [{ product_id: products.SHAMPOO, quantity_sent: 2 }],
  ...over,
});

/** Ends the employee's open assignment at the branch on `date` (Ko Aung's B3 assignment ending 04/Oct/2026). */
export async function assignmentEnds(
  prisma: PrismaService,
  employeeId: string,
  branchId: string,
  date: string,
): Promise<void> {
  await prisma.employee_branches.updateMany({
    where: { employee_id: employeeId, branch_id: branchId, effective_to: null },
    data: { effective_to: new Date(`${date}T00:00:00Z`) },
  });
}

/** What a refusal must leave untouched: transfers, lines, movements, levels and audit rows. */
export async function written(prisma: PrismaService) {
  return {
    transfers: await prisma.stock_transfers.count(),
    items: await prisma.stock_transfer_items.count(),
    movements: await prisma.stock_movements.count(),
    audit: await prisma.audit_events.count(),
    quantities: (
      await prisma.branch_stock_levels.findMany({ select: { id: true, quantity_on_hand: true } })
    )
      .map((row) => `${row.id}:${row.quantity_on_hand}`)
      .sort(),
  };
}
