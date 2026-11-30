import { randomUUID } from 'node:crypto';

import { LocationType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';

// add-service-prices — the SQL builders of the price scenarios: one price row, and a baseline that puts the
// fixture rows back after a test changed or added some. They write through Prisma, as the walk-in tests do,
// never through the endpoint under test. `audit_events` is append-only and is never touched.

const { branches } = FIXTURE_IDS;

const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

export interface PriceSpec {
  readonly service_id: string;
  readonly branch_id?: string;
  readonly location_type?: number;
  readonly service_variant_id?: string | null;
  readonly employee_id?: string | null;
  readonly amount: bigint;
  readonly duration_minutes?: number | null;
  readonly from: string;
  readonly to?: string | null;
  readonly archived_at?: Date | null;
}

/** A price row (BRANCH at B3 unless said otherwise); `from` / `to` are Myanmar dates. */
export async function addPrice(prisma: PrismaService, spec: PriceSpec): Promise<string> {
  const id = randomUUID();
  await prisma.service_prices.create({
    data: {
      id,
      branch_id: spec.branch_id ?? branches.B3,
      service_id: spec.service_id,
      service_variant_id: spec.service_variant_id ?? null,
      location_type: spec.location_type ?? LocationType.BRANCH,
      employee_id: spec.employee_id ?? null,
      price_amount: spec.amount,
      duration_minutes: spec.duration_minutes ?? null,
      effective_from: day(spec.from),
      effective_to: spec.to === undefined || spec.to === null ? null : day(spec.to),
      archived_at: spec.archived_at ?? null,
    },
  });
  return id;
}

/**
 * Takes the price rows of the seeded database; the returned function deletes every other row and puts those
 * back as they were (amount, duration, dates, archived).
 */
export async function priceBaseline(prisma: PrismaService): Promise<() => Promise<void>> {
  const rows = await prisma.service_prices.findMany();
  return async () => {
    // hard-delete: CG-TEST-09 — remove the price rows a test added; the fixture rows are put back below
    await prisma.service_prices.deleteMany({ where: { id: { notIn: rows.map((row) => row.id) } } });
    for (const row of rows) {
      await prisma.service_prices.update({
        where: { id: row.id },
        data: {
          price_amount: row.price_amount,
          duration_minutes: row.duration_minutes,
          effective_from: row.effective_from,
          effective_to: row.effective_to,
          archived_at: row.archived_at,
        },
      });
    }
  };
}
