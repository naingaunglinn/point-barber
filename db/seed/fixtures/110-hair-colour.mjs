// Fixture module 110 — Hair colour, the OPTIONS service (docs/plan/spec-fixtures.md §3 · §9 ·
// add-option-services design D3 · proposal reading 15): sold at B3 only, 90 minutes, Colour (Black,
// Brown) × Length (Short, Medium, Long) = 6 variants, shop prices from 01/Sep/2026 for five of them —
// Brown · Long is not sold — and Ko Aung and Ko Min may do it at B3. Whole MMK. The names are the DB
// Part 2 examples; `name_mm` is NOT NULL (D-DB-04). Development and test data only (`pnpm db:seed`).
import { variantKey } from '../../../packages/shared/src/catalog/variant-key.ts';
import { FIXTURE_IDS, fixtureRowId } from '../../../packages/shared/src/testing/fixture-ids.ts';

/** services.pricing_mode 2 OPTIONS; service_prices.location_type 1 BRANCH (DB Part 2 v1.3). */
const OPTIONS = 2;
const AT_BRANCH = 1;
export const EFFECTIVE_FROM = '2026-09-01';
export const BRANCH = 'B3';
export const MINUTES = 90;
export const ELIGIBLE = ['E004', 'E005'];

/**
 * The row numbers of this module in `branch_services`, `service_prices` and
 * `employee_service_eligibilities`: 110 × 100 + n, a block of its own, so they never meet the rows
 * 1 … 12 of modules 040 and 070 (an id taken there would make ON CONFLICT overwrite that row).
 */
export const FIRST_ROW = 110 * 100 + 1;

export const SERVICE = {
  key: 'HAIR_COLOUR',
  name_en: 'Hair colour',
  name_mm: 'ဆံပင်ဆေးဆိုး',
};

export const GROUPS = [
  {
    key: 'COLOUR',
    name_en: 'Colour',
    name_mm: 'အရောင်',
    values: [
      { key: 'BLACK', name_en: 'Black', name_mm: 'အနက်' },
      { key: 'BROWN', name_en: 'Brown', name_mm: 'အညို' },
    ],
  },
  {
    key: 'LENGTH',
    name_en: 'Length',
    name_mm: 'အရှည်',
    values: [
      { key: 'SHORT', name_en: 'Short', name_mm: 'တို' },
      { key: 'MEDIUM', name_en: 'Medium', name_mm: 'အလယ်အလတ်' },
      { key: 'LONG', name_en: 'Long', name_mm: 'ရှည်' },
    ],
  },
];

/** The six combinations in group order (Colour, Length); `price` null = not sold at B3. */
export const VARIANTS = [
  { key: 'BLACK_SHORT', values: ['BLACK', 'SHORT'], price: 25000 },
  { key: 'BLACK_MEDIUM', values: ['BLACK', 'MEDIUM'], price: 30000 },
  { key: 'BLACK_LONG', values: ['BLACK', 'LONG'], price: 35000 },
  { key: 'BROWN_SHORT', values: ['BROWN', 'SHORT'], price: 28000 },
  { key: 'BROWN_MEDIUM', values: ['BROWN', 'MEDIUM'], price: 33000 },
  { key: 'BROWN_LONG', values: ['BROWN', 'LONG'], price: null },
];

/** @param {{ query: (sql: string, values: unknown[]) => Promise<unknown> }} db */
export async function seed(db, { companyId }) {
  const branchId = FIXTURE_IDS.branches[BRANCH];
  const serviceId = FIXTURE_IDS.services[SERVICE.key];
  const ids = FIXTURE_IDS.hairColour;
  const category = FIXTURE_IDS.serviceCategories.SERVICES;
  await db.query(
    `INSERT INTO services (id, company_id, category_id, name_mm, name_en, pricing_mode, sort_order, status)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, 4, 1)
     ON CONFLICT (id) DO UPDATE SET company_id = EXCLUDED.company_id,
       category_id = EXCLUDED.category_id, name_mm = EXCLUDED.name_mm, name_en = EXCLUDED.name_en,
       pricing_mode = EXCLUDED.pricing_mode, sort_order = EXCLUDED.sort_order, status = 1,
       archived_at = NULL, updated_at = now()`,
    [serviceId, companyId, category, SERVICE.name_mm, SERVICE.name_en, OPTIONS],
  );
  await db.query(
    `INSERT INTO branch_services (id, branch_id, service_id, duration_minutes, status)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 1)
     ON CONFLICT (id) DO UPDATE SET branch_id = EXCLUDED.branch_id,
       service_id = EXCLUDED.service_id, duration_minutes = EXCLUDED.duration_minutes,
       status = 1, updated_at = now()`,
    [fixtureRowId('branch_services', FIRST_ROW), branchId, serviceId, MINUTES],
  );
  for (const [groupOrder, group] of GROUPS.entries()) {
    await db.query(
      `INSERT INTO service_option_groups (id, service_id, name_mm, name_en, sort_order)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET service_id = EXCLUDED.service_id, name_mm = EXCLUDED.name_mm,
         name_en = EXCLUDED.name_en, sort_order = EXCLUDED.sort_order, archived_at = NULL,
         updated_at = now()`,
      [ids.groups[group.key], serviceId, group.name_mm, group.name_en, groupOrder],
    );
    for (const [valueOrder, value] of group.values.entries()) {
      await db.query(
        `INSERT INTO service_option_values (id, option_group_id, name_mm, name_en, sort_order)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET option_group_id = EXCLUDED.option_group_id,
           name_mm = EXCLUDED.name_mm, name_en = EXCLUDED.name_en,
           sort_order = EXCLUDED.sort_order, archived_at = NULL, updated_at = now()`,
        [ids.values[value.key], ids.groups[group.key], value.name_mm, value.name_en, valueOrder],
      );
    }
  }
  let joinRow = 0;
  let priceRow = FIRST_ROW - 1;
  for (const variant of VARIANTS) {
    const variantId = ids.variants[variant.key];
    await db.query(
      `INSERT INTO service_variants (id, service_id, variant_key)
       VALUES ($1::uuid, $2::uuid, $3)
       ON CONFLICT (id) DO UPDATE SET service_id = EXCLUDED.service_id,
         variant_key = EXCLUDED.variant_key, archived_at = NULL`,
      [variantId, serviceId, variantKey(variant.values.map((value) => ids.values[value]))],
    );
    for (const value of variant.values) {
      joinRow += 1;
      await db.query(
        `INSERT INTO service_variant_values (id, service_variant_id, option_value_id)
         VALUES ($1::uuid, $2::uuid, $3::uuid)
         ON CONFLICT (id) DO UPDATE SET service_variant_id = EXCLUDED.service_variant_id,
           option_value_id = EXCLUDED.option_value_id`,
        [fixtureRowId('service_variant_values', joinRow), variantId, ids.values[value]],
      );
    }
    if (variant.price === null) continue;
    priceRow += 1;
    await db.query(
      `INSERT INTO service_prices (id, branch_id, service_id, service_variant_id, location_type,
                                   employee_id, price_amount, effective_from)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, NULL, $6, $7::date)
       ON CONFLICT (id) DO UPDATE SET branch_id = EXCLUDED.branch_id,
         service_id = EXCLUDED.service_id, service_variant_id = EXCLUDED.service_variant_id,
         location_type = EXCLUDED.location_type, employee_id = NULL,
         price_amount = EXCLUDED.price_amount, effective_from = EXCLUDED.effective_from,
         effective_to = NULL, archived_at = NULL, updated_at = now()`,
      [
        fixtureRowId('service_prices', priceRow),
        branchId,
        serviceId,
        variantId,
        AT_BRANCH,
        variant.price,
        EFFECTIVE_FROM,
      ],
    );
  }
  for (const [index, code] of ELIGIBLE.entries()) {
    await db.query(
      `INSERT INTO employee_service_eligibilities
         (id, employee_id, branch_id, service_id, home_allowed, effective_from, effective_to)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, false, $5::date, NULL)
       ON CONFLICT (id) DO UPDATE SET employee_id = EXCLUDED.employee_id,
         branch_id = EXCLUDED.branch_id, service_id = EXCLUDED.service_id, home_allowed = false,
         effective_from = EXCLUDED.effective_from, effective_to = NULL, archived_at = NULL,
         updated_at = now()`,
      [
        fixtureRowId('employee_service_eligibilities', FIRST_ROW + index),
        FIXTURE_IDS.employees[code],
        branchId,
        serviceId,
        EFFECTIVE_FROM,
      ],
    );
  }
}
