import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { LocationType, type OptionsViewDto, variantKey } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { z } from 'zod';

import type { PrismaService } from '../../src/common/database/prisma.service.js';

// add-option-services — the SQL test builders of the option scenarios: Perm (an OPTIONS service with one
// group and no price), extra price rows, the `OptionsSet` body of a stored view, and the reset that puts the
// fixture Hair colour back after a test changed it through the endpoint. They write through Prisma, as the
// walk-in tests do, never through the endpoint under test.

const { services, branches, hairColour } = FIXTURE_IDS;

const FIXTURE_110 = pathToFileURL(
  join(
    resolve(dirname(fileURLToPath(import.meta.url)), '../../../..'),
    'db/seed/fixtures/110-hair-colour.mjs',
  ),
).href;
type FixtureDb = { query: (sql: string, values: unknown[]) => Promise<unknown> };
const fixtureModule = z.object({
  seed: z.custom<(db: FixtureDb, context: { companyId: string }) => Promise<void>>(
    (value) => typeof value === 'function',
  ),
});

export interface PermService {
  readonly id: string;
  readonly groupId: string;
  readonly shortId: string;
  readonly longId: string;
  readonly variantIds: readonly string[];
}

/** Perm / ဆံပင်ကောက် — OPTIONS, sold at B3, one group Length / အရှည် (Short / တို, Long / ရှည်), no price row. */
export async function createPerm(prisma: PrismaService): Promise<PermService> {
  const company = await prisma.companies.findFirstOrThrow();
  const id = randomUUID();
  const groupId = randomUUID();
  const [shortId, longId] = [randomUUID(), randomUUID()] as const;
  await prisma.services.create({
    data: {
      id,
      company_id: company.id,
      category_id: FIXTURE_IDS.serviceCategories.SERVICES,
      name_mm: 'ဆံပင်ကောက်',
      name_en: 'Perm',
      pricing_mode: 2,
      sort_order: 5,
      status: 1,
    },
  });
  await prisma.branch_services.create({
    data: {
      id: randomUUID(),
      branch_id: branches.B3,
      service_id: id,
      duration_minutes: 120,
      status: 1,
    },
  });
  await prisma.service_option_groups.create({
    data: { id: groupId, service_id: id, name_mm: 'အရှည်', name_en: 'Length', sort_order: 0 },
  });
  await prisma.service_option_values.createMany({
    data: [
      { id: shortId, option_group_id: groupId, name_mm: 'တို', name_en: 'Short', sort_order: 0 },
      { id: longId, option_group_id: groupId, name_mm: 'ရှည်', name_en: 'Long', sort_order: 1 },
    ],
  });
  const variantIds: string[] = [];
  for (const valueId of [shortId, longId]) {
    const variantId = randomUUID();
    variantIds.push(variantId);
    await prisma.service_variants.create({
      data: { id: variantId, service_id: id, variant_key: variantKey([valueId]) },
    });
    await prisma.service_variant_values.create({
      data: { id: randomUUID(), service_variant_id: variantId, option_value_id: valueId },
    });
  }
  return { id, groupId, shortId, longId, variantIds };
}

/** Removes a service made by `createPerm`, with everything it holds. */
export async function removeService(prisma: PrismaService, serviceId: string): Promise<void> {
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_prices.deleteMany({ where: { service_id: serviceId } });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_variant_values.deleteMany({
    where: { service_variants: { service_id: serviceId } },
  });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_variants.deleteMany({ where: { service_id: serviceId } });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_option_values.deleteMany({
    where: { service_option_groups: { service_id: serviceId } },
  });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_option_groups.deleteMany({ where: { service_id: serviceId } });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.branch_services.deleteMany({ where: { service_id: serviceId } });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.services.deleteMany({ where: { id: serviceId } });
}

/** A BRANCH price row for a variant (`from` / `to` are Myanmar dates). */
export async function addVariantPrice(
  prisma: PrismaService,
  row: {
    service_id: string;
    service_variant_id: string;
    branch_id: string;
    amount: bigint;
    from: string;
    to?: string;
  },
): Promise<string> {
  const id = randomUUID();
  await prisma.service_prices.create({
    data: {
      id,
      branch_id: row.branch_id,
      service_id: row.service_id,
      service_variant_id: row.service_variant_id,
      location_type: LocationType.BRANCH,
      price_amount: row.amount,
      effective_from: new Date(`${row.from}T00:00:00Z`),
      effective_to: row.to === undefined ? null : new Date(`${row.to}T00:00:00Z`),
    },
  });
  return id;
}

/** The `OptionsSet` body that sends a stored view back unchanged (every group and value with its id). */
export interface OptionsBody {
  groups: {
    id?: string;
    name_mm: string;
    name_en?: string | null;
    values: { id?: string; name_mm: string; name_en?: string | null }[];
  }[];
}

export function setOf(view: Pick<OptionsViewDto, 'groups'>): OptionsBody {
  return {
    groups: view.groups.map((group) => ({
      id: group.id,
      name_mm: group.name_mm,
      name_en: group.name_en,
      values: group.values.map((value) => ({
        id: value.id,
        name_mm: value.name_mm,
        name_en: value.name_en,
      })),
    })),
  };
}

/**
 * Puts Hair colour back as fixture module 110 writes it: its options and price rows are deleted, then the
 * module's own `seed` runs again (it upserts by id and clears `archived_at`). `keepVariants` leaves the
 * `service_variants` rows in place for a test whose bookings hold a combination (a booking item points at it, so
 * the rows cannot be deleted); the seed upserts them by id, clears `archived_at` and keeps their `variant_key`.
 */
export async function resetHairColour(
  prisma: PrismaService,
  options: { readonly keepVariants?: boolean } = {},
): Promise<void> {
  const id = services.HAIR_COLOUR;
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_prices.deleteMany({ where: { service_id: id } });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_variant_values.deleteMany({
    where: { service_variants: { service_id: id } },
  });
  if (options.keepVariants !== true) {
    // hard-delete: CG-TEST-09 — test cleanup of rows the test created
    await prisma.service_variants.deleteMany({ where: { service_id: id } });
  }
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_option_values.deleteMany({
    where: { service_option_groups: { service_id: id } },
  });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_option_groups.deleteMany({ where: { service_id: id } });
  const company = await prisma.companies.findFirstOrThrow();
  const { seed } = fixtureModule.parse(await import(FIXTURE_110));
  await seed(
    { query: (sql, values) => prisma.$executeRawUnsafe(sql, ...values) },
    { companyId: company.id },
  );
}

/** Hair wash / Haircut back to SIMPLE with their price rows open and no options (after SIMPLE → OPTIONS). */
export async function restoreSimple(prisma: PrismaService, serviceId: string): Promise<void> {
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_variant_values.deleteMany({
    where: { service_variants: { service_id: serviceId } },
  });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_prices.deleteMany({
    where: { service_id: serviceId, NOT: { service_variant_id: null } },
  });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_variants.deleteMany({ where: { service_id: serviceId } });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_option_values.deleteMany({
    where: { service_option_groups: { service_id: serviceId } },
  });
  // hard-delete: CG-TEST-09 — test cleanup of rows the test created
  await prisma.service_option_groups.deleteMany({ where: { service_id: serviceId } });
  await prisma.service_prices.updateMany({
    where: { service_id: serviceId },
    data: { effective_to: null, archived_at: null },
  });
  await prisma.services.update({ where: { id: serviceId }, data: { pricing_mode: 1 } });
}

export { hairColour };
