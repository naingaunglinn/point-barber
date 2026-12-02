import { randomUUID } from 'node:crypto';

import {
  type Mmk,
  LateEntryReason,
  ScopeType,
  SaleItemLineType,
  SaleStatus,
  VisitStatus,
  businessDateOf,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { assignRole } from './roles.js';

// add-visit-manager-override task 1.3 — the visit rows V1 – V8 of the brief's "Fixture additions"
// (Monday 05/Oct/2026 at B3 unless stated), written straight into the tables by the builder: the
// visits list reads rows, so no START / FINISH call is needed, and the proxy START (V6) and the late
// entry (V5) need no other change. Each row meets the Part 4 checks of its status; a sale with lines
// is inserted OPEN with its lines and payment and then moved to FINISHED or CANCELLED, because the
// finished guard refuses a line or a payment on a closed sale. Money is bigint (Mmk).

const { branches, employees, users, services, customers } = FIXTURE_IDS;

export const at = (day: string, time: string): Date => new Date(`2026-10-${day}T${time}:00+06:30`);

type Person = 'E004' | 'E005' | 'E006';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const mmk = (amount: number): Mmk => BigInt(amount) as Mmk;
const dateColumn = (instant: Date): Date => new Date(`${businessDateOf(instant)}T00:00:00Z`);

export interface VisitLine {
  readonly service: string;
  readonly name: string;
  readonly price: number;
  /** A removed line keeps its row with the reason (D-VIS-05). */
  readonly removed?: boolean;
}

export interface VisitSpec {
  readonly id?: string;
  readonly branch: string;
  readonly performer: Person;
  /** Who recorded it; the performer unless a colleague recorded it. */
  readonly starter?: Person;
  readonly proxyReason?: 1 | 2;
  readonly startedAt: Date;
  readonly status: VisitStatus;
  /** COMPLETED / FINISHED: when the service was done; INCOMPLETE: when it was marked. */
  readonly closedAt?: Date;
  readonly finishedAt?: Date;
  readonly recordedAt?: Date;
  readonly lines: readonly VisitLine[];
  readonly customer?: string | null;
  readonly receipt?: string;
  readonly lateEntry?: boolean;
  readonly cashPaid?: number;
}

export interface BuiltVisit {
  readonly visitId: string;
  readonly saleId: string;
}

async function cashMethod(prisma: PrismaService): Promise<string> {
  return (await prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
}

/** One visit with its sale, lines and Cash payment, in the state `spec.status` names. */
export async function insertVisit(prisma: PrismaService, spec: VisitSpec): Promise<BuiltVisit> {
  const visitId = spec.id ?? randomUUID();
  const saleId = randomUUID();
  const starter = spec.starter ?? spec.performer;
  const closedAt = spec.closedAt ?? spec.startedAt;
  const total = spec.lines
    .filter((line) => line.removed !== true)
    .reduce((sum, line) => sum + line.price, 0);
  await prisma.visits.create({
    data: {
      id: visitId,
      client_request_id: randomUUID(),
      branch_id: spec.branch,
      performed_by_employee_id: employees[spec.performer],
      proxy_reason: spec.proxyReason ?? null,
      started_by_user_id: users[starter],
      started_at: spec.startedAt,
      business_date: dateColumn(spec.startedAt),
      status: spec.status,
      is_late_entry: spec.lateEntry === true,
      late_entry_reason: spec.lateEntry === true ? LateEntryReason.INTERNET_OUTAGE : null,
      completed_at:
        spec.status === VisitStatus.COMPLETED || spec.status === VisitStatus.FINISHED
          ? closedAt
          : null,
      completed_by_user_id:
        spec.status === VisitStatus.COMPLETED || spec.status === VisitStatus.FINISHED
          ? users[starter]
          : null,
      finished_at: spec.status === VisitStatus.FINISHED ? (spec.finishedAt ?? closedAt) : null,
      incomplete_at: spec.status === VisitStatus.INCOMPLETE ? closedAt : null,
      incomplete_by_user_id: spec.status === VisitStatus.INCOMPLETE ? users[starter] : null,
      incomplete_reason: spec.status === VisitStatus.INCOMPLETE ? 'Started by mistake' : null,
      ...(spec.recordedAt === undefined
        ? {}
        : { created_at: spec.recordedAt, updated_at: spec.recordedAt }),
    },
  });
  await prisma.sales.create({
    data: {
      id: saleId,
      client_request_id: randomUUID(),
      branch_id: spec.branch,
      visit_id: visitId,
      customer_id: spec.customer === undefined ? null : spec.customer,
      status: SaleStatus.OPEN,
      subtotal_amount: mmk(total),
      total_amount: mmk(total),
    },
  });
  let order = 0;
  for (const line of spec.lines) {
    order += 1;
    await prisma.sale_items.create({
      data: {
        id: randomUUID(),
        sale_id: saleId,
        sort_order: order,
        line_type: SaleItemLineType.SERVICE,
        service_id: line.service,
        performed_by_employee_id: employees[spec.performer],
        description_mm: line.name,
        quantity: 1,
        list_price_amount: mmk(line.price),
        unit_price_amount: mmk(line.price),
        ...(line.removed === true
          ? {
              removed_at: closedAt,
              removed_by_user_id: users[starter],
              removed_reason: 'Customer changed mind',
            }
          : {}),
      },
    });
  }
  if (spec.cashPaid !== undefined) {
    await prisma.payments.create({
      data: {
        id: randomUUID(),
        client_request_id: randomUUID(),
        sale_id: saleId,
        payment_method_id: await cashMethod(prisma),
        amount: mmk(spec.cashPaid),
        collected_by_employee_id: employees[spec.performer],
        received_at: spec.finishedAt ?? closedAt,
        recorded_by_user_id: users[starter],
      },
    });
  }
  if (spec.status === VisitStatus.FINISHED) {
    const receipt = spec.receipt;
    const match = receipt === undefined ? null : /-(\d{4})-([A-Z]{3})-(\d{5,})$/.exec(receipt);
    if (receipt === undefined || match === null)
      throw new Error('a FINISHED visit needs a receipt');
    const finishedAt = spec.finishedAt ?? closedAt;
    await prisma.sales.update({
      where: { id: saleId },
      data: {
        status: SaleStatus.FINISHED,
        receipt_number: receipt,
        receipt_year: Number(match[1]),
        receipt_month: MONTHS.indexOf(match[2] ?? '') + 1,
        receipt_seq: Number(match[3]),
        finished_at: finishedAt,
        finished_by_user_id: users[starter],
        business_date: dateColumn(finishedAt),
      },
    });
  } else if (spec.status === VisitStatus.INCOMPLETE) {
    await prisma.sales.update({
      where: { id: saleId },
      data: { status: SaleStatus.CANCELLED, cancelled_at: closedAt },
    });
  }
  return { visitId, saleId };
}

/** A service line of the builders: its service and the name the sale line keeps. */
export const lineOf = (service: 'HAIRCUT' | 'SHAVE', price: number): VisitLine => ({
  service: services[service],
  name: service === 'HAIRCUT' ? 'Haircut' : 'Shave',
  price,
});
const B3 = branches.B3;

export type VisitKey = 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6' | 'V7' | 'V8';

/** V1 – V8 of the brief's "Fixture additions", keyed by their names. */
export async function buildVisitDay(prisma: PrismaService): Promise<Record<VisitKey, BuiltVisit>> {
  const monday = (time: string) => at('05', time);
  return {
    V1: await insertVisit(prisma, {
      branch: B3,
      performer: 'E004',
      startedAt: monday('09:10'),
      status: VisitStatus.FINISHED,
      closedAt: monday('09:35'),
      finishedAt: monday('09:40'),
      lines: [lineOf('HAIRCUT', 10_000)],
      customer: customers.MA_SU,
      receipt: 'B3-2026-OCT-00001',
      cashPaid: 10_000,
    }),
    V2: await insertVisit(prisma, {
      branch: B3,
      performer: 'E005',
      startedAt: monday('09:50'),
      status: VisitStatus.COMPLETED,
      closedAt: monday('10:20'),
      lines: [lineOf('HAIRCUT', 8_000), lineOf('SHAVE', 3_000)],
    }),
    V3: await insertVisit(prisma, {
      branch: B3,
      performer: 'E004',
      startedAt: monday('10:05'),
      status: VisitStatus.STARTED,
      lines: [lineOf('HAIRCUT', 10_000)],
    }),
    V4: await insertVisit(prisma, {
      branch: B3,
      performer: 'E004',
      startedAt: monday('10:15'),
      status: VisitStatus.INCOMPLETE,
      closedAt: monday('10:16'),
      lines: [lineOf('HAIRCUT', 10_000)],
    }),
    // A late entry for Sunday 04/Oct, recorded on Monday at 10:50 AM.
    V5: await insertVisit(prisma, {
      branch: B3,
      performer: 'E005',
      startedAt: at('04', '15:10'),
      status: VisitStatus.FINISHED,
      closedAt: at('04', '15:30'),
      finishedAt: at('04', '15:40'),
      recordedAt: monday('10:50'),
      lines: [lineOf('HAIRCUT', 8_000)],
      receipt: 'B3-2026-OCT-00002',
      cashPaid: 8_000,
      lateEntry: true,
    }),
    // Ko Aung's walk-in recorded by Ko Min (proxy reason 1, inserted until the proxy START is on main).
    V6: await insertVisit(prisma, {
      branch: B3,
      performer: 'E004',
      starter: 'E005',
      proxyReason: 1,
      startedAt: monday('10:40'),
      status: VisitStatus.STARTED,
      lines: [lineOf('HAIRCUT', 10_000)],
    }),
    V7: await insertVisit(prisma, {
      branch: branches.B1,
      performer: 'E006',
      startedAt: monday('09:30'),
      status: VisitStatus.FINISHED,
      closedAt: monday('09:50'),
      finishedAt: monday('10:00'),
      lines: [lineOf('HAIRCUT', 6_000)],
      receipt: 'B1-2026-OCT-00001',
      cashPaid: 6_000,
    }),
    // Ko Aung's visit left open on Sunday evening.
    V8: await insertVisit(prisma, {
      branch: B3,
      performer: 'E004',
      startedAt: at('04', '20:50'),
      status: VisitStatus.COMPLETED,
      closedAt: at('04', '21:20'),
      lines: [lineOf('HAIRCUT', 10_000)],
    }),
  };
}

/** The test role "Visits viewer" (`visit.view` for B3 only) given to Ko Min (B3). */
export function giveVisitsViewer(prisma: PrismaService): Promise<unknown> {
  return assignRole(prisma, {
    name: 'Visits viewer',
    employeeId: employees.E005,
    codes: ['visit.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B3],
  });
}
