import { randomUUID } from 'node:crypto';

import {
  BookingStatus,
  LocationType,
  SaleItemLineType,
  SaleStatus,
  VisitStatus,
  businessDateOf,
  type StatusCode,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { seedCancelReasons } from './bookings.js';

// add-availability-lookup design D10 — the rows of the availability scenarios, inserted directly (#30 / #32 /
// #36 / #61 later write them through their own services). Nothing here is seeded. Dates are Myanmar
// calendar dates, times `HH:MM` Myanmar Time (CG-TIME-02). The base shifts first archive the generated ones
// of the window, else `schedule_shifts_no_overlap` refuses the insert (spec-fixtures §10.2).

const { branches, employees, users, customers, services, leaveTypes } = FIXTURE_IDS;

export const B1 = branches.B1;
export const B3 = branches.B3;
export const { E001: U_KYAW_ZIN, E004: KO_AUNG, E005: KO_MIN, E006: KO_HTET } = employees;
export const MA_THIDA = employees.E008;
export const { HAIRCUT, SHAVE, HAIR_WASH } = services;

/** The clock of every scenario: Monday 05/Oct/2026 10:00:00 AM Myanmar Time. */
export const NOW = new Date('2026-10-05T10:00:00+06:30');
export const WINDOW = { from: '2026-10-05', to: '2026-10-20' } as const;

export const mmt = (date: string, time: string): Date => new Date(`${date}T${time}:00+06:30`);
const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** Every date `from … to`, both inclusive. */
export function datesOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let at = day(from); at <= day(to); at = new Date(at.getTime() + 86_400_000)) {
    out.push(businessDateOf(at));
  }
  return out;
}

export interface ShiftSpec {
  readonly employee: string;
  readonly branch: string;
  readonly date: string;
  readonly start: string;
  readonly end: string;
  /** 1 PATTERN (default) · 2 MANUAL. */
  readonly source?: 1 | 2;
  readonly archived?: boolean;
}

/** One shift row; returns its id. */
export async function shiftRow(prisma: PrismaService, spec: ShiftSpec): Promise<string> {
  const id = randomUUID();
  await prisma.schedule_shifts.create({
    data: {
      id,
      employee_id: spec.employee,
      branch_id: spec.branch,
      shift_date: day(spec.date),
      starts_at: mmt(spec.date, spec.start),
      ends_at: mmt(spec.date, spec.end),
      source: spec.source ?? 1,
      archived_at: spec.archived === true ? NOW : null,
    },
  });
  return id;
}

/** Archives every shift of `employeeIds` dated inside the window (the generated ones). */
export async function archiveShifts(
  prisma: PrismaService,
  employeeIds: readonly string[],
  window: { readonly from: string; readonly to: string } = WINDOW,
): Promise<void> {
  await prisma.schedule_shifts.updateMany({
    where: {
      employee_id: { in: [...employeeIds] },
      shift_date: { gte: day(window.from), lte: day(window.to) },
      archived_at: null,
    },
    data: { archived_at: NOW },
  });
}

/** D10 "Base shifts": Ko Aung and Ko Min, B3, 9:00 AM – 9:00 PM, every date of the window. */
export async function baseShifts(prisma: PrismaService): Promise<void> {
  await archiveShifts(prisma, [KO_AUNG, KO_MIN, KO_HTET, U_KYAW_ZIN]);
  for (const employee of [KO_AUNG, KO_MIN]) {
    for (const date of datesOf(WINDOW.from, WINDOW.to)) {
      await shiftRow(prisma, { employee, branch: B3, date, start: '09:00', end: '21:00' });
    }
  }
}

export interface BookingSpec {
  readonly employee: string;
  readonly branch: string;
  readonly date: string;
  /** The booked time `HH:MM` – `HH:MM`; the block is the same unless `block` says otherwise. */
  readonly start: string;
  readonly end: string;
  readonly block?: { readonly start: string; readonly end: string };
  readonly status?: StatusCode<'bookings'>;
  readonly location?: number;
  readonly items?: readonly {
    readonly service: string;
    readonly price: bigint;
    readonly minutes: number;
    readonly buffer?: number;
  }[];
}

/** One staff booking (channel 2) of Ma Su with its items; the block times are written as given. */
export async function bookingRow(prisma: PrismaService, spec: BookingSpec): Promise<string> {
  const id = randomUUID();
  const block = spec.block ?? { start: spec.start, end: spec.end };
  await prisma.bookings.create({
    data: {
      id,
      branch_id: spec.branch,
      customer_id: customers.MA_SU,
      customer_name: 'Ma Su',
      booked_employee_id: spec.employee,
      location_type: spec.location ?? LocationType.BRANCH,
      ...(spec.location === LocationType.HOME
        ? { home_address: 'Test street', transport_fee_amount: 0 }
        : {}),
      channel: 2,
      created_by_user_id: users.E001,
      starts_at: mmt(spec.date, spec.start),
      ends_at: mmt(spec.date, spec.end),
      block_starts_at: mmt(spec.date, block.start),
      block_ends_at: mmt(spec.date, block.end),
      business_date: day(spec.date),
      status: spec.status ?? BookingStatus.BOOKED,
      manage_token_hash: `availability-${id}`,
      ...(spec.status === BookingStatus.CANCELLED
        ? {
            cancelled_at: NOW,
            cancelled_by_actor: 3,
            cancel_reason_id: (await seedCancelReasons(prisma)).CHANGE,
          }
        : {}),
      booking_items: {
        create: (spec.items ?? []).map((item, index) => ({
          id: randomUUID(),
          sort_order: index + 1,
          service_id: item.service,
          unit_price_amount: item.price,
          duration_minutes: item.minutes,
          buffer_minutes: item.buffer ?? 0,
        })),
      },
    },
  });
  return id;
}

export interface LeaveSpec {
  readonly employee: string;
  readonly start: string;
  readonly end?: string;
  /** 1 FULL (default) · 2 MORNING · 3 AFTERNOON. */
  readonly portion?: 1 | 2 | 3;
  readonly status: StatusCode<'leaves'>;
}

/** One leave of the fixture type "Paid leave"; a half day is one date only (DB Part 2). */
export async function leaveRow(prisma: PrismaService, spec: LeaveSpec): Promise<string> {
  const id = randomUUID();
  await prisma.leaves.create({
    data: {
      id,
      employee_id: spec.employee,
      leave_type_id: leaveTypes.PAID_LEAVE,
      start_date: day(spec.start),
      end_date: day(spec.end ?? spec.start),
      day_portion: spec.portion ?? 1,
      status: spec.status,
      requested_by_user_id: users.E001,
    },
  });
  return id;
}

/** One branch closure; `archived` marks it removed. */
export async function closureRow(
  prisma: PrismaService,
  spec: {
    readonly branch: string;
    readonly start: string;
    readonly end: string;
    readonly archived?: boolean;
  },
): Promise<string> {
  const id = randomUUID();
  await prisma.branch_closures.create({
    data: {
      id,
      branch_id: spec.branch,
      start_date: day(spec.start),
      end_date: day(spec.end),
      notice_mm: 'ပိတ်ရက် (စမ်းသပ်)',
      notice_en: 'Closed (test)',
      created_by_user_id: users.E001,
      archived_at: spec.archived === true ? NOW : null,
    },
  });
  return id;
}

export interface VisitSpec {
  readonly employee: string;
  readonly branch?: string;
  /** The Myanmar date and time the visit STARTed. */
  readonly date: string;
  readonly start: string;
  /** The service lines of its sale (line type 1), in order; none = a walk-in with no line yet. */
  readonly lines?: readonly string[];
  readonly bookingId?: string;
  readonly location?: number;
  /** A COMPLETEd visit (status 2) with this completion time `HH:MM`. */
  readonly completedAt?: string;
  readonly lateEntry?: boolean;
}

/** One walk-in visit and its OPEN sale with service lines; returns the visit id and the sale id. */
export async function visitRow(
  prisma: PrismaService,
  spec: VisitSpec,
): Promise<{ visitId: string; saleId: string }> {
  const visitId = randomUUID();
  const saleId = randomUUID();
  const branch = spec.branch ?? B3;
  const startedAt = mmt(spec.date, spec.start);
  const completed = spec.completedAt === undefined ? null : mmt(spec.date, spec.completedAt);
  await prisma.visits.create({
    data: {
      id: visitId,
      client_request_id: randomUUID(),
      branch_id: branch,
      booking_id: spec.bookingId ?? null,
      performed_by_employee_id: spec.employee,
      location_type: spec.location ?? LocationType.BRANCH,
      ...(spec.location === LocationType.HOME ? { home_address: 'Test street' } : {}),
      status: completed === null ? VisitStatus.STARTED : VisitStatus.COMPLETED,
      started_at: startedAt,
      started_by_user_id: users.E001,
      completed_at: completed,
      completed_by_user_id: completed === null ? null : users.E001,
      business_date: day(spec.date),
      ...(spec.lateEntry === true ? { is_late_entry: true, late_entry_reason: 1 } : {}),
    },
  });
  await prisma.sales.create({
    data: {
      id: saleId,
      client_request_id: randomUUID(),
      branch_id: branch,
      visit_id: visitId,
      status: SaleStatus.OPEN,
    },
  });
  for (const [index, service] of (spec.lines ?? []).entries()) {
    await prisma.sale_items.create({
      data: {
        id: randomUUID(),
        sale_id: saleId,
        sort_order: index + 1,
        line_type: SaleItemLineType.SERVICE,
        service_id: service,
        performed_by_employee_id: spec.employee,
        description_mm: 'Service',
        list_price_amount: 8000n,
        unit_price_amount: 8000n,
      },
    });
  }
  return { visitId, saleId };
}
