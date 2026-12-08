import { randomUUID } from 'node:crypto';

import { SaleItemLineType, VisitStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';

// add-price-override tasks 2.4 / 2.5 — an OPEN sale at B3 written directly for the cases no endpoint on `main`
// builds yet: a HOME visit with its TRANSPORT_FEE line (add-booking-visit-start #40, point-sdd #75) and an OPEN
// difference sale (a sale without a visit that holds a SERVICE line — add-sale-adjustments P4.SAL.13). The totals
// are the lines' sum, as `Sales.recomputeTotals` leaves them with both charges OFF. Test data only.

const { branches, employees, services, users } = FIXTURE_IDS;
const DAY = '2026-10-05';

export interface OpenSale {
  readonly saleId: string;
  readonly items: string[];
}

interface OpenLine {
  readonly type: SaleItemLineType;
  readonly price: bigint;
  readonly performer: string | null;
  readonly service?: string;
}

async function build(
  prisma: PrismaService,
  visit: 'home' | false,
  lines: readonly OpenLine[],
): Promise<OpenSale> {
  const visitId = visit === false ? null : randomUUID();
  if (visitId !== null) {
    await prisma.visits.create({
      data: {
        id: visitId,
        client_request_id: randomUUID(),
        branch_id: branches.B3,
        performed_by_employee_id: employees.E004,
        started_by_user_id: users.E004,
        started_at: new Date(`${DAY}T10:00:00+06:30`),
        business_date: new Date(`${DAY}T00:00:00Z`),
        status: VisitStatus.STARTED,
        location_type: 2,
        home_address: 'No. 12, Pearl Street, Mayangone',
      },
    });
  }
  const saleId = randomUUID();
  await prisma.sales.create({
    data: {
      id: saleId,
      client_request_id: randomUUID(),
      branch_id: branches.B3,
      visit_id: visitId,
    },
  });
  const items: string[] = [];
  for (const [index, line] of lines.entries()) {
    const id = randomUUID();
    items.push(id);
    await prisma.sale_items.create({
      data: {
        id,
        sale_id: saleId,
        sort_order: index + 1,
        line_type: line.type,
        service_id: line.service ?? null,
        performed_by_employee_id: line.performer,
        description_mm: 'Test line',
        quantity: 1,
        list_price_amount: line.price,
        unit_price_amount: line.price,
      },
    });
  }
  const total = lines.reduce((sum, line) => sum + line.price, 0n);
  await prisma.sales.update({
    where: { id: saleId },
    data: { subtotal_amount: total, total_amount: total },
  });
  return { saleId, items };
}

/** Ko Aung's HOME visit: Haircut 8,000 (the branch price) and the transport fee 6,000 — total 14,000. */
export const homeVisitSale = (prisma: PrismaService) =>
  build(prisma, 'home', [
    {
      type: SaleItemLineType.SERVICE,
      price: 8_000n,
      performer: employees.E004,
      service: services.HAIRCUT,
    },
    { type: SaleItemLineType.TRANSPORT_FEE, price: 6_000n, performer: null },
  ]);

/** An OPEN difference sale of 3,000: one SERVICE line, no visit. */
export const openDifferenceSale = (prisma: PrismaService) =>
  build(prisma, false, [
    {
      type: SaleItemLineType.SERVICE,
      price: 3_000n,
      performer: employees.E004,
      service: services.SHAVE,
    },
  ]);
