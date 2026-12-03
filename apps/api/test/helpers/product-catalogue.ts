import { randomUUID } from 'node:crypto';

import {
  ProductCategoryStatus,
  ProductStatus,
  REFUND_DAMAGED_REASON_ID,
  SaleStatus,
  ScopeType,
} from '@point/shared';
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

/** The fixture categories as module 190 writes them, in order (design "Scenario rows"). */
const FIXTURE_CATEGORIES = [
  { id: PC.STYLING, name_mm: 'ဆံပင်ပုံသွင်း', name_en: 'Styling' },
  { id: PC.HAIR_COLOUR, name_mm: 'ဆံပင်ဆေး', name_en: 'Hair colour' },
  { id: PC.HAIR_CARE, name_mm: 'ဆံပင်ထိန်း', name_en: 'Hair care' },
] as const;

/**
 * Back to the three fixture categories: ACTIVE, named, in place, not archived and last saved before the
 * scenario clock (10:00 AM MMT), so a write at 10:05 AM is a later `updated_at`; every other one archived.
 */
export async function resetCategories(prisma: PrismaService): Promise<void> {
  const fixture = Object.values(PC);
  await prisma.product_categories.updateMany({
    where: { id: { notIn: fixture }, archived_at: null },
    data: { archived_at: new Date('2026-10-01T00:00:00Z') },
  });
  for (const [index, category] of FIXTURE_CATEGORIES.entries()) {
    await prisma.product_categories.update({
      where: { id: category.id },
      data: {
        name_mm: category.name_mm,
        name_en: category.name_en,
        sort_order: index + 1,
        status: ProductCategoryStatus.ACTIVE,
        archived_at: null,
        updated_at: new Date('2026-10-05T09:00:00+06:30'),
      },
    });
  }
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

/** The fixture products as module 190 writes them (design "Scenario rows"). */
const FIXTURE_PRODUCTS = [
  {
    id: PRODUCT.POMADE,
    category_id: PC.STYLING,
    name_mm: 'ပိုမိတ်',
    name_en: 'Pomade',
    sku: 'PMD-001',
    is_sellable: true,
    sell_price_amount: 12000n,
    default_low_stock_threshold: 3,
  },
  {
    id: PRODUCT.HAIR_COLOUR_BLACK,
    category_id: PC.HAIR_COLOUR,
    name_mm: 'ဆံပင်ဆေး အနက်',
    name_en: 'Hair colour black',
    sku: 'HC-BLK',
    is_sellable: false,
    sell_price_amount: null,
    default_low_stock_threshold: 2,
  },
  {
    id: PRODUCT.SHAMPOO,
    category_id: PC.HAIR_CARE,
    name_mm: 'ခေါင်းလျှော်ရည်',
    name_en: 'Shampoo',
    sku: null,
    is_sellable: false,
    sell_price_amount: null,
    default_low_stock_threshold: 2,
  },
] as const;

/**
 * The stock-side rows the builders insert, removed in the order the foreign keys need (they are scenario
 * rows, not history: no audit row, no movement). OPEN sales are found by their product line.
 */
export async function clearStockRows(prisma: PrismaService): Promise<void> {
  const sales = await prisma.sales.findMany({
    where: { status: SaleStatus.OPEN, sale_items: { some: { product_id: { not: null } } } },
    select: { id: true },
  });
  const saleIds = sales.map((sale) => sale.id);
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.sale_items.deleteMany({ where: { sale_id: { in: saleIds } } });
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.sales.deleteMany({ where: { id: { in: saleIds } } });
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.stock_count_items.deleteMany();
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.stock_counts.deleteMany();
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.purchase_items.deleteMany();
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.purchases.deleteMany();
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.stock_transfer_items.deleteMany();
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.stock_transfers.deleteMany();
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.branch_stock_levels.deleteMany();
}

/**
 * Back to the three fixture products and categories: ACTIVE, named, priced, not archived and last saved
 * before the scenario clock (10:00 AM MMT), every other product removed, and no stock row. Products
 * written by a test carry no foreign key once `clearStockRows` ran.
 */
export async function resetProducts(prisma: PrismaService): Promise<void> {
  await clearStockRows(prisma);
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.products.deleteMany({ where: { id: { notIn: Object.values(PRODUCT) } } });
  await resetCategories(prisma);
  // First every fixture product to a name and SKU of its own, so a test that swapped them cannot make the
  // reset collide with `products_name_active` / `products_sku_active`.
  for (const product of FIXTURE_PRODUCTS) {
    await prisma.products.update({
      where: { id: product.id },
      data: { name_mm: product.id, sku: null, archived_at: new Date('2026-10-01T00:00:00Z') },
    });
  }
  for (const product of FIXTURE_PRODUCTS) {
    await prisma.products.update({
      where: { id: product.id },
      data: {
        ...product,
        status: ProductStatus.ACTIVE,
        archived_at: null,
        updated_at: new Date('2026-10-05T09:00:00+06:30'),
      },
    });
  }
}

/** The stored `updated_at` as a client echoes it (`expected_updated_at`). */
export async function currentStamp(prisma: PrismaService, id: string): Promise<string> {
  const row = await prisma.products.findUniqueOrThrow({
    where: { id },
    select: { updated_at: true },
  });
  return row.updated_at.toISOString();
}

/** The fixture supplier as module 190 writes it (design "Scenario rows"). */
export const SHWE_HLA = { name: 'Shwe Hla Trading', phone: '09 450 000 222' } as const;

/**
 * Back to the one fixture supplier: ACTIVE, named, not archived and last saved before the scenario clock
 * (10:00 AM MMT), every other supplier removed once nothing refers to it (`clearStockRows` removed the
 * purchases that did). The fixture row is first parked under its id so a test that renamed another supplier
 * to "Shwe Hla Trading" cannot make the reset collide with `suppliers_name_active`.
 */
export async function resetSuppliers(prisma: PrismaService): Promise<void> {
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.purchase_items.deleteMany();
  // hard-delete: CG-TEST-09 — scenario rows the builders inserted, not history
  await prisma.purchases.deleteMany();
  // hard-delete: CG-TEST-09 — suppliers a previous test created
  await prisma.suppliers.deleteMany({ where: { id: { not: SUPPLIER.SHWE_HLA } } });
  await prisma.suppliers.update({
    where: { id: SUPPLIER.SHWE_HLA },
    data: {
      name: SUPPLIER.SHWE_HLA,
      archived_at: new Date('2026-10-01T00:00:00Z'),
    },
  });
  await prisma.suppliers.update({
    where: { id: SUPPLIER.SHWE_HLA },
    data: {
      ...SHWE_HLA,
      address: 'No. 5, Supply Road, Yangon',
      notes: null,
      status: 1,
      archived_at: null,
      updated_at: new Date('2026-10-05T09:00:00+06:30'),
    },
  });
}

/** The fixture reasons as module 190 writes them, in order (design "Scenario rows"). */
const FIXTURE_REASONS = [
  { id: REASON.DAMAGED, name_mm: 'ပျက်စီး', name_en: 'Damaged' },
  { id: REASON.LOST, name_mm: 'ပျောက်', name_en: 'Lost' },
  { id: REASON.ENTRY_ERROR, name_mm: 'ရိုက်မှား', name_en: 'Entry error' },
] as const;

/**
 * Back to the fixture reasons (Damaged 1, Lost 2, Entry error 3: ACTIVE, named, in place, last saved before
 * the scenario clock) beside the base-seeded write-off reason, which keeps its place at 1. A reason a test
 * created is removed (the ledger is append-only, so a test that writes a movement names a fixture reason,
 * which is never removed).
 */
export async function resetReasons(prisma: PrismaService): Promise<void> {
  // hard-delete: CG-TEST-09 — reasons a previous test created
  await prisma.stock_adjustment_reasons.deleteMany({
    where: { id: { notIn: [...Object.values(REASON), REFUND_DAMAGED_REASON_ID] } },
  });
  for (const reason of FIXTURE_REASONS) {
    await prisma.stock_adjustment_reasons.update({
      where: { id: reason.id },
      data: { name_mm: reason.id },
    });
  }
  for (const [index, reason] of FIXTURE_REASONS.entries()) {
    await prisma.stock_adjustment_reasons.update({
      where: { id: reason.id },
      data: {
        name_mm: reason.name_mm,
        name_en: reason.name_en,
        sort_order: index + 1,
        status: 1,
        updated_at: new Date('2026-10-05T09:00:00+06:30'),
      },
    });
  }
  await prisma.stock_adjustment_reasons.update({
    where: { id: REFUND_DAMAGED_REASON_ID },
    data: { sort_order: 1, status: 1, updated_at: new Date('2026-10-05T09:00:00+06:30') },
  });
}
