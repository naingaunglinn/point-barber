import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { BookingItems } from '../src/modules/booking/index.js';
import { Sales } from '../src/modules/sales/index.js';
import { VisitBusyRegistry } from '../src/modules/scheduling/index.js';
import {
  B1,
  B3,
  HAIRCUT,
  KO_AUNG,
  KO_HTET,
  KO_MIN,
  NOW,
  SHAVE,
  bookingRow,
  visitRow,
} from './builders/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup task 3.7 — `VisitBusyPort` (scheduling), `VisitBusy` (delivery), `Sales.activeServiceLines`
// and `BookingItems.plannedMinutes` (P2-RULE-10 step 3 · P4-RULE-02 · D-VIS-13): the in-progress visits of
// barbers with the minutes their planned items take. Fixture lengths: Haircut 30 min, Shave 15, buffer 0.
const { employees, users } = FIXTURE_IDS;
const KO_THURA = employees.E007;
const MA_HNIN = employees.E002;
const AT = new Date('2026-10-05T10:10:00+06:30');

let s: SeededApp;
let prisma: PrismaService;

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
});
afterAll(() => s.close());

const inProgress = (ids: string[]) =>
  s.app.get(VisitBusyRegistry).visits.inProgress(prisma, { employee_ids: ids, now: AT });

describe('VisitBusy.inProgress (VisitBusyPort)', () => {
  it('Scenario: the 10:05 AM Haircut walk-in is 30 minutes', async () => {
    await visitRow(prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '10:05',
      lines: [HAIRCUT],
    });
    expect(await inProgress([KO_AUNG])).toStrictEqual([
      {
        employee_id: KO_AUNG,
        started_at: new Date('2026-10-05T10:05:00+06:30'),
        planned_minutes: 30,
      },
    ]);
  });

  it('Scenario: a walk-in with no service line is null', async () => {
    await visitRow(prisma, { employee: KO_MIN, date: '2026-10-05', start: '10:05' });
    expect(await inProgress([KO_MIN])).toStrictEqual([
      {
        employee_id: KO_MIN,
        started_at: new Date('2026-10-05T10:05:00+06:30'),
        planned_minutes: null,
      },
    ]);
  });

  it('Scenario: Haircut + Shave at another branch is 45 minutes', async () => {
    await visitRow(prisma, {
      employee: KO_HTET,
      branch: B1,
      date: '2026-10-05',
      start: '10:08',
      lines: [HAIRCUT, SHAVE],
    });
    const [visit] = await inProgress([KO_HTET]);
    expect(visit?.planned_minutes).toBe(45);
  });

  it('Scenario: a COMPLETEd visit and a late entry are not returned', async () => {
    await visitRow(prisma, {
      employee: KO_THURA,
      branch: B3,
      date: '2026-10-05',
      start: '10:05',
      lines: [HAIRCUT],
      completedAt: '10:08',
    });
    await visitRow(prisma, {
      employee: KO_THURA,
      branch: B3,
      date: '2026-10-05',
      start: '09:00',
      lines: [HAIRCUT],
      lateEntry: true,
    });
    expect(await inProgress([KO_THURA])).toStrictEqual([]);
  });

  it('Scenario: a booking-origin visit takes the sum of its booking items (duration + buffer)', async () => {
    const booking = await bookingRow(prisma, {
      employee: MA_HNIN,
      branch: B3,
      date: '2026-10-05',
      start: '10:00',
      end: '10:45',
      status: 2,
      items: [
        { service: HAIRCUT, price: 8000n, minutes: 30, buffer: 5 },
        { service: SHAVE, price: 3000n, minutes: 15 },
      ],
    });
    await visitRow(prisma, {
      employee: MA_HNIN,
      date: '2026-10-05',
      start: '10:00',
      bookingId: booking,
    });
    const [visit] = await inProgress([MA_HNIN]);
    expect(visit?.planned_minutes).toBe(50);
  });

  it('Scenario: a visit that started after now is not in progress', async () => {
    await visitRow(prisma, { employee: employees.E003, date: '2026-10-05', start: '11:00' });
    expect(await inProgress([employees.E003])).toStrictEqual([]);
  });

  it('Scenario: no employees, no read', async () => {
    expect(await inProgress([])).toStrictEqual([]);
  });
});

describe('Sales.activeServiceLines', () => {
  it('Scenario: only the active SERVICE lines, with their variant', async () => {
    const { saleId } = await visitRow(prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '09:00',
      lines: [HAIRCUT, SHAVE],
      completedAt: '09:20',
    });
    await prisma.sale_items.updateMany({
      where: { sale_id: saleId, service_id: SHAVE },
      data: {
        removed_at: NOW,
        removed_by_user_id: users.E001,
        removed_reason: 'Customer changed mind',
      },
    });
    expect(await s.app.get(Sales).activeServiceLines(prisma, [saleId])).toStrictEqual([
      { sale_id: saleId, service_id: HAIRCUT, service_variant_id: null },
    ]);
    expect(await s.app.get(Sales).activeServiceLines(prisma, [])).toStrictEqual([]);
  });
});

describe('BookingItems.plannedMinutes', () => {
  it('Scenario: Σ duration + buffer per booking; a booking with no item is absent', async () => {
    const two = await bookingRow(prisma, {
      employee: KO_MIN,
      branch: B3,
      date: '2026-10-08',
      start: '10:00',
      end: '10:45',
      items: [
        { service: HAIRCUT, price: 8000n, minutes: 30, buffer: 10 },
        { service: SHAVE, price: 3000n, minutes: 15, buffer: 10 },
      ],
    });
    const none = await bookingRow(prisma, {
      employee: KO_MIN,
      branch: B3,
      date: '2026-10-09',
      start: '10:00',
      end: '10:30',
    });
    const minutes = await s.app.get(BookingItems).plannedMinutes(prisma, [two, none]);
    expect(minutes.get(two)).toBe(65);
    expect(minutes.has(none)).toBe(false);
    expect((await s.app.get(BookingItems).plannedMinutes(prisma, [])).size).toBe(0);
  });
});
