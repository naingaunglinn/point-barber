import { randomUUID } from 'node:crypto';

import { ProductCategoryStatus, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { assignRole } from './roles.js';

// add-product-catalogue — the helpers of the integration tests (design "Scenario rows"): the fixture ids,
// the two test roles of the reach matrix assigned to Ko Zaw at B1, and the scenario category Shaving.

export const PC = FIXTURE_IDS.productCategories;
export const PRODUCT = FIXTURE_IDS.products;
export const SUPPLIER = FIXTURE_IDS.suppliers;
export const REASON = FIXTURE_IDS.stockAdjustmentReasons;

/** "Catalogue editor" at B1 for Ko Zaw (design D3): the three update codes, at branch scope only. */
export function catalogueEditor(prisma: PrismaService) {
  return assignRole(prisma, {
    name: 'Catalogue editor',
    employeeId: FIXTURE_IDS.employees.E003,
    codes: ['product.update', 'supplier.update', 'stock_adjustment_reason.update'],
    scope: ScopeType.BRANCHES,
    branchIds: [FIXTURE_IDS.branches.B1],
  });
}

/** "Catalogue viewer" at B1 for Ko Zaw (design D3): the three view codes. */
export function catalogueViewer(prisma: PrismaService) {
  return assignRole(prisma, {
    name: 'Catalogue viewer',
    employeeId: FIXTURE_IDS.employees.E003,
    codes: ['product.view', 'supplier.view', 'stock_adjustment_reason.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [FIXTURE_IDS.branches.B1],
  });
}

/** The scenario category မုတ်ဆိတ်ရိတ် ပစ္စည်း / Shaving at the end of the list (design "Scenario rows"). */
export const SHAVING = { name_mm: 'မုတ်ဆိတ်ရိတ် ပစ္စည်း', name_en: 'Shaving' } as const;

/** A category row written directly: Shaving unless given, ACTIVE, `sort_order` 4. */
export async function addCategory(
  prisma: PrismaService,
  options: {
    readonly name_mm?: string;
    readonly name_en?: string | null;
    readonly sort_order?: number;
    readonly archived_at?: Date;
  } = {},
): Promise<string> {
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const id = randomUUID();
  await prisma.product_categories.create({
    data: {
      id,
      company_id: company.id,
      name_mm: options.name_mm ?? SHAVING.name_mm,
      name_en: options.name_en === undefined ? SHAVING.name_en : options.name_en,
      sort_order: options.sort_order ?? 4,
      status: ProductCategoryStatus.ACTIVE,
      archived_at: options.archived_at ?? null,
    },
  });
  return id;
}

/** Back to the three fixture categories, ACTIVE, in place and not archived; every other one archived. */
export async function resetCategories(prisma: PrismaService): Promise<void> {
  const fixture = Object.values(PC);
  await prisma.product_categories.updateMany({
    where: { id: { notIn: fixture }, archived_at: null },
    data: { archived_at: new Date('2026-10-01T00:00:00Z') },
  });
  await prisma.product_categories.updateMany({
    where: { id: PC.STYLING },
    data: { sort_order: 1 },
  });
  await prisma.product_categories.updateMany({
    where: { id: PC.HAIR_COLOUR },
    data: { sort_order: 2 },
  });
  await prisma.product_categories.updateMany({
    where: { id: PC.HAIR_CARE },
    data: { sort_order: 3 },
  });
  await prisma.product_categories.updateMany({
    where: { id: { in: fixture } },
    data: { archived_at: null, status: ProductCategoryStatus.ACTIVE },
  });
}

/**
 * The audit rows of the master tables written since `mark()`: `audit_events` is append-only (the database
 * refuses UPDATE and DELETE), so a test cannot clear it and reads only what its own requests added.
 */
export function auditTracker(prisma: PrismaService, entityType: string) {
  let seen = new Set<string>();
  return {
    async mark(): Promise<void> {
      const rows = await prisma.audit_events.findMany({
        where: { entity_type: entityType },
        select: { id: true },
      });
      seen = new Set(rows.map((row) => row.id));
    },
    async rows(action?: string) {
      const rows = await prisma.audit_events.findMany({
        where: { entity_type: entityType, ...(action === undefined ? {} : { action }) },
        orderBy: [{ occurred_at: 'asc' }, { id: 'asc' }],
        select: { id: true, action: true, branch_id: true, before_data: true, after_data: true },
      });
      return rows.filter((row) => !seen.has(row.id));
    },
  };
}
