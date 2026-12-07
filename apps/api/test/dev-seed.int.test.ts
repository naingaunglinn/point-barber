import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { PERMISSIONS, REFUND_DAMAGED_REASON_ID } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { runSeed } from '../src/cli/run-seed.js';
import { PrismaService } from '../src/common/database/prisma.service.js';
import { SEED_ROLES } from '../src/modules/people/index.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-foundation-auth-access tasks 3.6–3.8 — `pnpm db:seed` (design D16 · spec-fixtures §1–§3, §9): the
// base seed and the fixture modules on a fresh database; a second run changes no row count.
const FIXTURES = join(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../..'),
  'db/seed/fixtures',
);
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;

beforeAll(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url });
  prisma = t.app.get(PrismaService);
});
afterAll(async () => {
  await t.close();
  await db.drop();
});

const TABLES = [
  'companies',
  'branches',
  'users',
  'employees',
  'employee_branches',
  'roles',
  'role_permissions',
  'employee_roles',
  'employee_role_branches',
  'service_categories',
  'services',
  'branch_services',
  'service_prices',
  'payment_methods',
  'customers',
  'employee_service_eligibilities',
  'branch_opening_hours',
  'schedule_patterns',
  // add-leave-types (fixture module 150)
  'leave_types',
  'booking_cancel_reasons',
  // add-option-services (fixture module 110)
  'service_option_groups',
  'service_option_values',
  'service_variants',
  'service_variant_values',
  // add-product-catalogue (fixture module 190)
  'product_categories',
  'products',
  'suppliers',
  'stock_adjustment_reasons',
] as const;

async function counts(): Promise<Record<string, number>> {
  const entries = await Promise.all(
    TABLES.map(async (table) => {
      const rows = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*) AS n FROM ${table}`,
      );
      return [table, Number(rows[0]?.n ?? 0)] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/** The `GRANTS` a fixture module exports: the codes it adds to a role created before them. */
const fixtureGrants = z.array(z.object({ role: z.string(), codes: z.array(z.string()) }));

/**
 * The codes each role holds after `pnpm db:seed` on a fresh database, sorted (owner 18/Nov/2026, #40):
 * Admin every catalogue code; Manager and Barber their seed-role codes plus the `GRANTS` of every
 * fixture module that exports some, loaded as runSeed loads them. A new code changes no number here.
 */
async function expectedRoleCodes(): Promise<Record<string, string[]>> {
  const roles = new Map<string, Set<string>>(
    SEED_ROLES.map((role) => [
      role.name_en,
      new Set<string>(role.codes === 'all' ? PERMISSIONS.map((entry) => entry.code) : role.codes),
    ]),
  );
  const files = readdirSync(FIXTURES).filter((name) => /^\d{3}-[a-z0-9-]+\.mjs$/.test(name));
  for (const file of files) {
    const module: unknown = await import(pathToFileURL(join(FIXTURES, file)).href);
    if (typeof module !== 'object' || module === null || !('GRANTS' in module)) continue;
    for (const grant of fixtureGrants.parse(module.GRANTS)) {
      // A module may also create a role of its own (320: the two commission test roles).
      const held = roles.get(grant.role) ?? new Set<string>();
      roles.set(grant.role, held);
      for (const code of grant.codes) held.add(code);
    }
  }
  return Object.fromEntries([...roles].map(([role, codes]) => [role, [...codes].sort()]));
}

describe('pnpm db:seed (tasks 3.6–3.8)', () => {
  it('writes the base seed and the fixture rows; a second run changes no row count', async () => {
    const roleCodes = Object.values(await expectedRoleCodes());
    await runSeed(t.app, FIXTURES);
    const first = await counts();
    expect(first).toStrictEqual({
      companies: 1,
      branches: 3,
      users: 9,
      employees: 9,
      employee_branches: 11,
      // The three seed roles and the two test roles of add-commission-plans module 320.
      roles: 5,
      // One row per code of expectedRoleCodes(); the next test checks them code by code.
      role_permissions: roleCodes.reduce((sum, codes) => sum + codes.length, 0),
      employee_roles: 8,
      employee_role_branches: 7,
      service_categories: 1,
      // 3 simple services + Hair colour (add-option-services module 110): 1 B3 row, 5 priced variants.
      services: 4,
      branch_services: 10,
      service_prices: 15,
      payment_methods: 2,
      customers: 1,
      employee_service_eligibilities: 14,
      branch_opening_hours: 21,
      // add-schedule-patterns module 300 — spec-fixtures §10.1: 6 + 6 + 5 + 2 + 6 + 6.
      schedule_patterns: 31,
      // add-leave-types module 150 — spec-fixtures §10.3: Paid leave, Sick leave, Unpaid leave.
      leave_types: 3,
      // add-booking-cancel-reasons — the four presets of the base seed (design D3), no fixture module.
      booking_cancel_reasons: 4,
      // add-option-services module 110 — design D3: Colour, Length · 2 + 3 values · 2 × 3 variants · 2 values each.
      service_option_groups: 2,
      service_option_values: 5,
      service_variants: 6,
      service_variant_values: 12,
      // add-product-catalogue module 190 — the scenario rows of design D3.
      product_categories: 3,
      products: 3,
      suppliers: 1,
      // The three scenario reasons + the write-off reason of the base seed (add-product-lines design D3).
      stock_adjustment_reasons: 4,
    });
    await runSeed(t.app, FIXTURES);
    expect(await counts()).toStrictEqual(first);
  });

  it('gives Admin every catalogue code, Manager and Barber their seed codes and fixture grants', async () => {
    const rows = await prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id`;
    const held = new Map<string, string[]>();
    for (const row of rows) held.set(row.role, [...(held.get(row.role) ?? []), row.code]);
    expect(
      Object.fromEntries([...held].map(([role, codes]) => [role, [...codes].sort()])),
    ).toStrictEqual(await expectedRoleCodes());
  });

  it('gives U Kyaw Zin the Admin role at company scope and Ma Hnin the Manager role for B3', async () => {
    const rows = await prisma.$queryRaw<
      { code: string; role: string; scope: number; branches: string | null }[]
    >`
      SELECT e.employee_code AS code, r.name_en AS role, er.scope_type AS scope,
             string_agg(b.code, ',' ORDER BY b.code) AS branches
      FROM employee_roles er
      JOIN employees e ON e.id = er.employee_id
      JOIN roles r ON r.id = er.role_id
      LEFT JOIN employee_role_branches erb ON erb.employee_role_id = er.id
      LEFT JOIN branches b ON b.id = erb.branch_id
      WHERE e.employee_code IN ('E001', 'E002', 'E009')
      GROUP BY e.employee_code, r.name_en, er.scope_type ORDER BY e.employee_code`;
    expect(rows).toStrictEqual([
      { code: 'E001', role: 'Admin', scope: 1, branches: null },
      { code: 'E002', role: 'Manager', scope: 2, branches: 'B3' },
      { code: 'E009', role: 'Barber', scope: 2, branches: 'B3' },
    ]);
  });

  it('seeds Hair colour: Colour × Length at B3, 90 minutes, Brown · Long not sold (add-option-services task 1.4)', async () => {
    const rows = await prisma.$queryRaw<
      { key: string; label: string; amount: bigint | null; minutes: number }[]
    >`
      SELECT v.variant_key AS key,
             (SELECT string_agg(ov.name_en, ' · ' ORDER BY og.sort_order)
                FROM service_variant_values vv
                JOIN service_option_values ov ON ov.id = vv.option_value_id
                JOIN service_option_groups og ON og.id = ov.option_group_id
               WHERE vv.service_variant_id = v.id) AS label,
             p.price_amount AS amount, bs.duration_minutes AS minutes
      FROM service_variants v
      JOIN services s ON s.id = v.service_id
      JOIN branch_services bs ON bs.service_id = s.id
      LEFT JOIN service_prices p ON p.service_variant_id = v.id AND p.location_type = 1
      WHERE s.name_en = 'Hair colour' AND s.pricing_mode = 2
      ORDER BY label`;
    expect(rows.map((r) => [r.label, r.amount, r.minutes])).toStrictEqual([
      ['Black · Long', 35000n, 90],
      ['Black · Medium', 30000n, 90],
      ['Black · Short', 25000n, 90],
      ['Brown · Long', null, 90],
      ['Brown · Medium', 33000n, 90],
      ['Brown · Short', 28000n, 90],
    ]);
    for (const row of rows) expect(row.key).toMatch(/^[0-9a-f-]{36}\|[0-9a-f-]{36}$/);
    const eligible = await prisma.$queryRaw<{ code: string; branch: string }[]>`
      SELECT e.employee_code AS code, b.code AS branch FROM employee_service_eligibilities x
      JOIN services s ON s.id = x.service_id JOIN employees e ON e.id = x.employee_id
      JOIN branches b ON b.id = x.branch_id WHERE s.name_en = 'Hair colour' ORDER BY e.employee_code`;
    expect(eligible).toStrictEqual([
      { code: 'E004', branch: 'B3' },
      { code: 'E005', branch: 'B3' },
    ]);
  });

  it('prices Haircut 6,000 / 7,000 / 8,000 and Ko Aung’s Haircut at B3 10,000', async () => {
    const rows = await prisma.$queryRaw<
      { branch: string; employee: string | null; amount: bigint }[]
    >`
      SELECT b.code AS branch, e.employee_code AS employee, p.price_amount AS amount
      FROM service_prices p JOIN branches b ON b.id = p.branch_id
      JOIN services s ON s.id = p.service_id LEFT JOIN employees e ON e.id = p.employee_id
      WHERE s.name_en = 'Haircut' ORDER BY b.code, e.employee_code NULLS FIRST`;
    expect(rows.map((r) => [r.branch, r.employee, r.amount])).toStrictEqual([
      ['B1', null, 6000n],
      ['B2', null, 7000n],
      ['B3', null, 8000n],
      ['B3', 'E004', 10000n],
    ]);
  });

  // add-walkin-visit-checkout tasks 1.7 – 1.9 (fixture modules 050 – 090).
  it('sets the fixture KBZPay pattern ^KBZ[0-9]{10}$ on KBZPAY, CASH untouched', async () => {
    const rows = await prisma.payment_methods.findMany({
      orderBy: { sort_order: 'asc' },
      select: { code: true, reference_regex: true },
    });
    expect(rows).toStrictEqual([
      { code: 'CASH', reference_regex: null },
      { code: 'KBZPAY', reference_regex: '^KBZ[0-9]{10}$' },
    ]);
  });

  it('has Ma Su as 09 7712 3456 → +95977123456', async () => {
    expect(
      await prisma.customers.findMany({
        select: { name: true, phone: true, phone_normalized: true },
      }),
    ).toStrictEqual([{ name: 'Ma Su', phone: '09 7712 3456', phone_normalized: '+95977123456' }]);
  });

  it('makes the four active barbers eligible for the three services at their branch only', async () => {
    const rows = await prisma.$queryRaw<{ code: string; branch: string; service: string }[]>`
      SELECT e.employee_code AS code, b.code AS branch, s.name_en AS service
      FROM employee_service_eligibilities x
      JOIN employees e ON e.id = x.employee_id JOIN branches b ON b.id = x.branch_id
      JOIN services s ON s.id = x.service_id
      WHERE x.effective_to IS NULL AND x.archived_at IS NULL`;
    const by = new Map<string, string[]>();
    for (const row of rows) {
      const key = `${row.code} ${row.branch}`;
      by.set(key, [...(by.get(key) ?? []), row.service]);
    }
    const all = ['Hair wash', 'Haircut', 'Shave'];
    // Ko Aung and Ko Min may also do Hair colour, sold at B3 only (add-option-services module 110).
    const b3 = ['Hair colour', ...all];
    expect(
      Object.fromEntries([...by].map(([key, services]) => [key, [...services].sort()])),
    ).toStrictEqual({ 'E004 B3': b3, 'E005 B3': b3, 'E006 B1': all, 'E007 B2': all });
  });

  it('opens B1 – B3 9:00 AM – 9:00 PM on all seven days', async () => {
    const rows = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM branch_opening_hours
      WHERE NOT is_closed AND opens_at = '09:00' AND closes_at = '21:00'`;
    expect(Number(rows[0]?.n)).toBe(21);
  });

  it('Ma Hnin holds visit.view / update / delete, sale.view and sale.finish_override for B3 only', async () => {
    const rows = await prisma.$queryRaw<{ code: string; branches: string }[]>`
      SELECT p.code, string_agg(DISTINCT b.code, ',') AS branches
      FROM employee_roles er
      JOIN employees e ON e.id = er.employee_id
      JOIN role_permissions rp ON rp.role_id = er.role_id
      JOIN permissions p ON p.id = rp.permission_id
      JOIN employee_role_branches erb ON erb.employee_role_id = er.id
      JOIN branches b ON b.id = erb.branch_id
      WHERE e.employee_code = 'E002' AND er.revoked_at IS NULL
        AND p.code IN ('visit.view', 'visit.update', 'visit.delete', 'sale.view', 'sale.finish_override')
      GROUP BY p.code ORDER BY p.code`;
    expect(rows).toStrictEqual([
      { code: 'sale.finish_override', branches: 'B3' },
      { code: 'sale.view', branches: 'B3' },
      { code: 'visit.delete', branches: 'B3' },
      { code: 'visit.update', branches: 'B3' },
      { code: 'visit.view', branches: 'B3' },
    ]);
  });

  it('module 090 gives the Part 4 codes to roles created before Part 4, once', async () => {
    // A role set as the Part 1 seed left it: drop the Part 4 links of Manager and Barber.
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.$executeRaw`DELETE FROM role_permissions rp USING roles r, permissions p
      WHERE rp.role_id = r.id AND rp.permission_id = p.id AND r.name_en IN ('Manager', 'Barber')
        AND p.module IN ('visit', 'sale', 'payment', 'discount')`;
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<{ role: string; n: bigint }[]>`
      SELECT r.name_en AS role, count(*) AS n FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module IN ('visit', 'sale', 'payment', 'discount') AND r.name_en IN ('Manager', 'Barber')
      GROUP BY r.name_en ORDER BY r.name_en`;
    expect(rows.map((row) => [row.role, Number(row.n)])).toStrictEqual([
      ['Barber', 2],
      ['Manager', 13],
    ]);
  });

  // add-customer-management task 1.3 — Part 3 §7 · spec-fixtures §9.
  it('module 170 gives the customer codes to roles created before Part 3, once', async () => {
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.$executeRaw`DELETE FROM role_permissions rp USING roles r, permissions p
      WHERE rp.role_id = r.id AND rp.permission_id = p.id AND r.name_en IN ('Manager', 'Barber')
        AND p.module = 'customer'`;
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'customer' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;
    expect(rows).toStrictEqual([
      { role: 'Barber', code: 'customer.create' },
      { role: 'Barber', code: 'customer.view' },
      { role: 'Manager', code: 'customer.create' },
      { role: 'Manager', code: 'customer.update' },
      { role: 'Manager', code: 'customer.view' },
    ]);
  });

  // add-staff-booking task 1.3 — Part 3 §7 · spec-fixtures §9 (module 180): Ma Hnin four codes at B3, Ko Aung
  // booking.view at B3, Ko Htet booking.view at B1 (E002, E004, E006).
  it('module 180 gives the booking codes to roles created before this change, once', async () => {
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.$executeRaw`DELETE FROM role_permissions rp USING roles r, permissions p
      WHERE rp.role_id = r.id AND rp.permission_id = p.id AND r.name_en IN ('Manager', 'Barber')
        AND p.module = 'booking'`;
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'booking' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;
    expect(rows).toStrictEqual([
      { role: 'Barber', code: 'booking.view' },
      { role: 'Manager', code: 'booking.create' },
      { role: 'Manager', code: 'booking.delete' },
      { role: 'Manager', code: 'booking.update' },
      { role: 'Manager', code: 'booking.view' },
    ]);
    const people = await prisma.$queryRaw<{ person: string; code: string; branches: string }[]>`
      SELECT e.employee_code AS person, p.code, string_agg(DISTINCT b.code, ',') AS branches
      FROM employee_roles er
      JOIN employees e ON e.id = er.employee_id
      JOIN role_permissions rp ON rp.role_id = er.role_id
      JOIN permissions p ON p.id = rp.permission_id
      JOIN employee_role_branches erb ON erb.employee_role_id = er.id
      JOIN branches b ON b.id = erb.branch_id
      WHERE p.module = 'booking' AND er.revoked_at IS NULL AND e.employee_code IN ('E002', 'E004', 'E006')
      GROUP BY e.employee_code, p.code ORDER BY e.employee_code, p.code`;
    expect(people).toStrictEqual([
      { person: 'E002', code: 'booking.create', branches: 'B3' },
      { person: 'E002', code: 'booking.delete', branches: 'B3' },
      { person: 'E002', code: 'booking.update', branches: 'B3' },
      { person: 'E002', code: 'booking.view', branches: 'B3' },
      { person: 'E004', code: 'booking.view', branches: 'B3' },
      { person: 'E006', code: 'booking.view', branches: 'B1' },
    ]);
  });

  // add-service-catalogue task 1.4 — design D3.
  it('module 100 gives service.view and service.update to a Manager role created before Part 2, once', async () => {
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.$executeRaw`DELETE FROM role_permissions rp USING roles r, permissions p
      WHERE rp.role_id = r.id AND rp.permission_id = p.id AND r.name_en = 'Manager'
        AND p.module = 'service'`;
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'service' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;
    expect(rows).toStrictEqual([
      { role: 'Manager', code: 'service.update' },
      { role: 'Manager', code: 'service.view' },
    ]);
  });
});

// add-product-catalogue task 1.6 — fixture module 190 (design D3 "Scenario rows" · spec-fixtures §9 pattern).
// The refusal under APP_ENV=production is the seed guard's, for every module: seed-guard.test.ts.
describe('fixture 190-product-catalogue (add-product-catalogue task 1.6)', () => {
  it('writes the scenario rows with their fixed ids; a second run adds nothing', async () => {
    await runSeed(t.app, FIXTURES);
    const read = async () => ({
      categories: await prisma.$queryRaw`
        SELECT id::text, name_mm, name_en, sort_order, status FROM product_categories ORDER BY sort_order`,
      products: await prisma.$queryRaw`
        SELECT p.id::text, c.name_en AS category, p.name_en, p.sku, p.is_sellable,
               p.sell_price_amount::text AS price, p.default_low_stock_threshold AS threshold, p.status
        FROM products p JOIN product_categories c ON c.id = p.category_id ORDER BY p.name_en`,
      suppliers: await prisma.$queryRaw`
        SELECT id::text, name, phone, address, status FROM suppliers`,
      reasons: await prisma.$queryRaw`
        SELECT id::text, name_mm, name_en, sort_order, status FROM stock_adjustment_reasons
        WHERE id <> ${REFUND_DAMAGED_REASON_ID}::uuid ORDER BY sort_order`,
    });
    const first = await read();
    await runSeed(t.app, FIXTURES);
    expect(await read()).toStrictEqual(first);
    expect(first.products).toStrictEqual([
      {
        id: FIXTURE_IDS.products.HAIR_COLOUR_BLACK,
        category: 'Hair colour',
        name_en: 'Hair colour black',
        sku: 'HC-BLK',
        is_sellable: false,
        price: null,
        threshold: 2,
        status: 1,
      },
      {
        id: FIXTURE_IDS.products.POMADE,
        category: 'Styling',
        name_en: 'Pomade',
        sku: 'PMD-001',
        is_sellable: true,
        price: '12000',
        threshold: 3,
        status: 1,
      },
      {
        id: FIXTURE_IDS.products.SHAMPOO,
        category: 'Hair care',
        name_en: 'Shampoo',
        sku: null,
        is_sellable: false,
        price: null,
        threshold: 2,
        status: 1,
      },
    ]);
    expect(first.categories).toMatchObject([
      { name_en: 'Styling', sort_order: 1 },
      { name_en: 'Hair colour', sort_order: 2 },
      { name_en: 'Hair care', sort_order: 3 },
    ]);
    expect(first.suppliers).toMatchObject([{ name: 'Shwe Hla Trading', phone: '09 450 000 222' }]);
    expect(first.reasons).toMatchObject([
      { name_en: 'Damaged', sort_order: 1 },
      { name_en: 'Lost', sort_order: 2 },
      { name_en: 'Entry error', sort_order: 3 },
    ]);
  });

  it('gives product.view and supplier.view to a Manager role created before Part 6, once', async () => {
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.$executeRaw`DELETE FROM role_permissions rp USING roles r, permissions p
      WHERE rp.role_id = r.id AND rp.permission_id = p.id AND r.name_en = 'Manager'
        AND p.module IN ('product', 'supplier', 'stock_adjustment_reason')`;
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module IN ('product', 'supplier', 'stock_adjustment_reason')
        AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;
    expect(rows).toStrictEqual([
      { role: 'Manager', code: 'product.view' },
      { role: 'Manager', code: 'supplier.view' },
    ]);
  });
});

// add-service-eligibility task 1.3 — spec "Two eligibility codes exist and the Manager seed holds both"
// (Part 2 §12 · ADR-012 · D-ROLE-09 · API-PERM-06): fixture module 130 on the fixture people.
describe('add-service-eligibility · services-pricing · Two eligibility codes exist and the Manager seed holds both', () => {
  const eligibilityGrants = () =>
    prisma.$queryRaw<
      { code: string; permission: string; scope: number; branches: string | null }[]
    >`
      SELECT e.employee_code AS code, p.code AS permission, er.scope_type AS scope,
             string_agg(b.code, ',' ORDER BY b.code) AS branches
      FROM employee_roles er
      JOIN employees e ON e.id = er.employee_id
      JOIN role_permissions rp ON rp.role_id = er.role_id
      JOIN permissions p ON p.id = rp.permission_id
      LEFT JOIN employee_role_branches erb ON erb.employee_role_id = er.id
      LEFT JOIN branches b ON b.id = erb.branch_id
      WHERE e.employee_code IN ('E002', 'E003', 'E004') AND er.revoked_at IS NULL
        AND p.module = 'eligibility'
      GROUP BY e.employee_code, p.code, er.scope_type ORDER BY e.employee_code, p.code`;

  it('Scenario: The fixture people — Ma Hnin B3 only, Ko Zaw B1 only, Ko Aung neither', async () => {
    await runSeed(t.app, FIXTURES);
    expect(await eligibilityGrants()).toStrictEqual([
      { code: 'E002', permission: 'eligibility.update', scope: 2, branches: 'B3' },
      { code: 'E002', permission: 'eligibility.view', scope: 2, branches: 'B3' },
      { code: 'E003', permission: 'eligibility.update', scope: 2, branches: 'B1' },
      { code: 'E003', permission: 'eligibility.view', scope: 2, branches: 'B1' },
    ]);
  });

  it('module 130 gives the two codes to a Manager role created before them, once', async () => {
    // hard-delete: CG-TEST-09 — test set-up: a role as a build before the module left it; a role-permission link is a join row, not a transactional record
    await prisma.$executeRaw`DELETE FROM role_permissions rp USING roles r, permissions p
      WHERE rp.role_id = r.id AND rp.permission_id = p.id AND r.name_en = 'Manager'
        AND p.module = 'eligibility'`;
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'eligibility' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;
    expect(rows).toStrictEqual([
      { role: 'Manager', code: 'eligibility.update' },
      { role: 'Manager', code: 'eligibility.view' },
    ]);
  });
});

// add-stock-levels-usage task 1.6 — fixture module 200 (design D3): the four stock codes on a Manager role and
// `stock.usage` on a Barber role created before this change. The refusal under APP_ENV=production is the
// seed guard's, for every module: seed-guard.test.ts.
describe('fixture 200-stock-grants (add-stock-levels-usage task 1.6)', () => {
  const stockLinks = () =>
    prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'stock' AND p.code <> 'stock.count' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;

  it('leaves a fresh database as the base seed made it, and a second run adds nothing', async () => {
    await runSeed(t.app, FIXTURES);
    const first = await stockLinks();
    await runSeed(t.app, FIXTURES);
    expect(await stockLinks()).toStrictEqual(first);
    expect(first).toStrictEqual([
      { role: 'Barber', code: 'stock.usage' },
      { role: 'Manager', code: 'stock.adjust' },
      { role: 'Manager', code: 'stock.update' },
      { role: 'Manager', code: 'stock.usage' },
      { role: 'Manager', code: 'stock.view' },
    ]);
  });

  it('gives the codes to roles created before this change, once', async () => {
    // hard-delete: CG-TEST-09 — the links of a role created before this change, so the module adds them again
    await prisma.role_permissions.deleteMany({
      where: {
        permissions: { module: 'stock' },
        roles: { name_en: { in: ['Manager', 'Barber'] } },
      },
    });
    expect(await stockLinks()).toStrictEqual([]);
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    expect(await stockLinks()).toHaveLength(5);
  });
});

// add-stock-transfers task 1.5 — fixture module 220 (design D9): the six transfer codes on a Manager role created
// before this change; the Barber gets none (owner D4). A fresh database already has them from the base seed.
describe('fixture 220-transfer-grants (add-stock-transfers task 1.5)', () => {
  const links = () =>
    prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'transfer' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;

  it('leaves a fresh database as the base seed made it, and a second run adds nothing', async () => {
    await runSeed(t.app, FIXTURES);
    const first = await links();
    await runSeed(t.app, FIXTURES);
    expect(await links()).toStrictEqual(first);
    expect(first.map((row) => `${row.role}:${row.code}`)).toStrictEqual(
      ['delete', 'create', 'receive', 'send', 'update', 'view']
        .sort()
        .map((action) => `Manager:transfer.${action}`),
    );
  });

  it('gives the codes to a role created before this change, once', async () => {
    // hard-delete: CG-TEST-09 — the links of a role created before this change, so the module adds them again
    await prisma.role_permissions.deleteMany({
      where: { permissions: { module: 'transfer' }, roles: { name_en: 'Manager' } },
    });
    expect(await links()).toStrictEqual([]);
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    expect(await links()).toHaveLength(6);
  });
});

// add-purchases task 1.5 — fixture module 210 (design D13): the four CRUD purchase codes on a Manager role created
// before this change; the Barber gets none, and `purchase.post` stays with the Admin (owner D2). A fresh database
// already has them from the base seed.
describe('fixture 210-purchase-grants (add-purchases task 1.5)', () => {
  const links = () =>
    prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'purchase' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;

  it('leaves a fresh database as the base seed made it, and a second run adds nothing', async () => {
    await runSeed(t.app, FIXTURES);
    const first = await links();
    await runSeed(t.app, FIXTURES);
    expect(await links()).toStrictEqual(first);
    expect(first.map((row) => `${row.role}:${row.code}`)).toStrictEqual(
      ['create', 'delete', 'update', 'view'].map((action) => `Manager:purchase.${action}`),
    );
  });

  it('gives the codes to a role created before this change, once', async () => {
    // hard-delete: CG-TEST-09 — the links of a role created before this change, so the module adds them again
    await prisma.role_permissions.deleteMany({
      where: { permissions: { module: 'purchase' }, roles: { name_en: 'Manager' } },
    });
    expect(await links()).toStrictEqual([]);
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    expect(await links()).toHaveLength(4);
  });
});

// add-stock-counts task 1.5 — fixture module 230 (design D3): `stock.count` on a Manager role created before this
// change; the Barber gets none. A fresh database already has it from the base seed.
describe('fixture 230-count-grants (add-stock-counts task 1.5)', () => {
  const links = () =>
    prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.code = 'stock.count' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en`;

  it('leaves a fresh database as the base seed made it, and a second run adds nothing', async () => {
    await runSeed(t.app, FIXTURES);
    const first = await links();
    await runSeed(t.app, FIXTURES);
    expect(await links()).toStrictEqual(first);
    expect(first).toStrictEqual([{ role: 'Manager', code: 'stock.count' }]);
  });

  it('gives the code to a role created before this change, once', async () => {
    // hard-delete: CG-TEST-09 — the link of a role created before this change, so the module adds it again
    await prisma.role_permissions.deleteMany({
      where: { permissions: { code: 'stock.count' }, roles: { name_en: 'Manager' } },
    });
    expect(await links()).toStrictEqual([]);
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    expect(await links()).toStrictEqual([{ role: 'Manager', code: 'stock.count' }]);
  });
});

// add-leave-requests task 1.2 — fixture module 160 (design D1): the five leave codes on a Manager role created
// before this change; the Barber gets none. A fresh database already has them from the base seed.
describe('fixture 160-leave-grants (add-leave-requests task 1.2)', () => {
  const links = () =>
    prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'leave' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;

  it('leaves a fresh database as the base seed made it, and a second run adds nothing', async () => {
    await runSeed(t.app, FIXTURES);
    const first = await links();
    await runSeed(t.app, FIXTURES);
    expect(await links()).toStrictEqual(first);
    expect(first.map((row) => `${row.role}:${row.code}`)).toStrictEqual(
      ['approve', 'create', 'delete', 'update', 'view'].map((action) => `Manager:leave.${action}`),
    );
  });

  it('gives the codes to a role created before this change, once', async () => {
    // hard-delete: CG-TEST-09 — the links of a role created before this change, so the module adds them again
    await prisma.role_permissions.deleteMany({
      where: { permissions: { module: 'leave' }, roles: { name_en: 'Manager' } },
    });
    expect(await links()).toStrictEqual([]);
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    expect(await links()).toHaveLength(5);
  });
});

// add-attendance-records task 1.2 — fixture module 340 (design D1): the four attendance codes on a Manager role
// created before this change; the Barber gets none. A fresh database already has them from the base seed.
describe('fixture 340-attendance-grants (add-attendance-records task 1.2)', () => {
  const links = () =>
    prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'attendance' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;

  it('leaves a fresh database as the base seed made it, and a second run adds nothing', async () => {
    await runSeed(t.app, FIXTURES);
    const first = await links();
    await runSeed(t.app, FIXTURES);
    expect(await links()).toStrictEqual(first);
    expect(first.map((row) => `${row.role}:${row.code}`)).toStrictEqual(
      ['create', 'resolve', 'update', 'view'].map((action) => `Manager:attendance.${action}`),
    );
  });

  it('gives the codes to a role created before this change, once', async () => {
    // hard-delete: CG-TEST-09 — the links of a role created before this change, so the module adds them again
    await prisma.role_permissions.deleteMany({
      where: { permissions: { module: 'attendance' }, roles: { name_en: 'Manager' } },
    });
    expect(await links()).toStrictEqual([]);
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    expect(await links()).toHaveLength(4);
  });
});

// add-audit-log-screen task 1.1 — fixture module 350: `audit.view` on a Manager role created before this change;
// the Barber gets none. A fresh database already has it from the base seed.
describe('fixture 350-audit-grants (add-audit-log-screen task 1.1)', () => {
  const links = () =>
    prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'audit' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;

  it('leaves a fresh database as the base seed made it, and a second run adds nothing', async () => {
    await runSeed(t.app, FIXTURES);
    const first = await links();
    await runSeed(t.app, FIXTURES);
    expect(await links()).toStrictEqual(first);
    expect(first).toStrictEqual([{ role: 'Manager', code: 'audit.view' }]);
  });

  it('gives the code to a role created before this change, once', async () => {
    // hard-delete: CG-TEST-09 — the link of a role created before this change, so the module adds it again
    await prisma.role_permissions.deleteMany({
      where: { permissions: { module: 'audit' }, roles: { name_en: 'Manager' } },
    });
    expect(await links()).toStrictEqual([]);
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    expect(await links()).toStrictEqual([{ role: 'Manager', code: 'audit.view' }]);
  });
});

// add-schedule-patterns task 1.6 — spec "Two schedule codes exist" (Part 2 §12 · ADR-012 · D-ROLE-09) and
// the weekly patterns of spec-fixtures §10.1 (fixture modules 300 and 310).
describe('add-schedule-patterns · scheduling · Two schedule codes exist', () => {
  const scheduleGrants = () =>
    prisma.$queryRaw<
      { code: string; permission: string; scope: number; branches: string | null }[]
    >`
      SELECT e.employee_code AS code, p.code AS permission, er.scope_type AS scope,
             string_agg(b.code, ',' ORDER BY b.code) AS branches
      FROM employee_roles er
      JOIN employees e ON e.id = er.employee_id
      JOIN role_permissions rp ON rp.role_id = er.role_id
      JOIN permissions p ON p.id = rp.permission_id
      LEFT JOIN employee_role_branches erb ON erb.employee_role_id = er.id
      LEFT JOIN branches b ON b.id = erb.branch_id
      WHERE e.employee_code IN ('E002', 'E003', 'E004') AND er.revoked_at IS NULL
        AND p.module = 'schedule'
      GROUP BY e.employee_code, p.code, er.scope_type ORDER BY e.employee_code, p.code`;

  it('Scenario: The fixture Manager', async () => {
    await runSeed(t.app, FIXTURES);
    // Ma Hnin the four codes for B3 only, Ko Zaw for B1 only; Ko Aung (Barber) none.
    const four = ['schedule.create', 'schedule.delete', 'schedule.update', 'schedule.view'];
    expect(await scheduleGrants()).toStrictEqual([
      ...four.map((permission) => ({ code: 'E002', permission, scope: 2, branches: 'B3' })),
      ...four.map((permission) => ({ code: 'E003', permission, scope: 2, branches: 'B1' })),
    ]);
  });

  it('module 310 gives the four codes to a Manager role created before them, once', async () => {
    // A Manager role as a build before this change left it: no schedule link.
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.$executeRaw`DELETE FROM role_permissions rp USING roles r, permissions p
      WHERE rp.role_id = r.id AND rp.permission_id = p.id AND r.name_en = 'Manager'
        AND p.module = 'schedule'`;
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'schedule' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;
    expect(rows).toStrictEqual([
      { role: 'Manager', code: 'schedule.create' },
      { role: 'Manager', code: 'schedule.delete' },
      { role: 'Manager', code: 'schedule.update' },
      { role: 'Manager', code: 'schedule.view' },
    ]);
  });

  it('seeds the weekly patterns of §10.1 from 01/Sep/2026, open-ended', async () => {
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<
      { code: string; day: number; branch: string; hours: string; open: boolean }[]
    >`
      SELECT e.employee_code AS code, sp.day_of_week AS day, b.code AS branch,
             to_char(sp.start_time, 'HH24:MI') || '-' || to_char(sp.end_time, 'HH24:MI') AS hours,
             sp.effective_to IS NULL AND sp.archived_at IS NULL
               AND sp.effective_from = DATE '2026-09-01' AS open
      FROM schedule_patterns sp
      JOIN employees e ON e.id = sp.employee_id
      JOIN branches b ON b.id = sp.branch_id
      WHERE e.employee_code IN ('E001', 'E004')
      ORDER BY e.employee_code, sp.day_of_week, sp.start_time`;
    expect(rows).toStrictEqual([
      { code: 'E001', day: 1, branch: 'B1', hours: '09:00-13:00', open: true },
      { code: 'E001', day: 1, branch: 'B3', hours: '14:00-18:00', open: true },
      ...[1, 2, 3, 4, 5, 6].map((day) => ({
        code: 'E004',
        day,
        branch: 'B3',
        hours: '09:00-21:00',
        open: true,
      })),
    ]);
  });
});

// add-leave-types task 1.7 — the three development leave types of spec-fixtures §10.3 (D-LV-01 · design
// D3 · Recorded reading 1): invented, not the shop's list; ACTIVE, not archived, in their order.
describe('add-leave-types · fixture module 150', () => {
  it('seeds Paid leave, Sick leave and Unpaid leave with their paid flag and order', async () => {
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<
      {
        name_en: string;
        name_mm: string;
        is_paid: boolean;
        sort_order: number;
        status: number;
        archived: boolean;
      }[]
    >`
      SELECT name_en, name_mm, is_paid, sort_order, status, archived_at IS NOT NULL AS archived
      FROM leave_types ORDER BY sort_order`;
    expect(rows).toStrictEqual([
      {
        name_en: 'Paid leave',
        name_mm: 'လစာရခွင့်',
        is_paid: true,
        sort_order: 1,
        status: 1,
        archived: false,
      },
      {
        name_en: 'Sick leave',
        name_mm: 'ဆေးခွင့်',
        is_paid: false,
        sort_order: 2,
        status: 1,
        archived: false,
      },
      {
        name_en: 'Unpaid leave',
        name_mm: 'လစာမဲ့ခွင့်',
        is_paid: false,
        sort_order: 3,
        status: 1,
        archived: false,
      },
    ]);
  });
});

// add-attendance-clock task 1.2 — fixture module 330 (API Part 5 §14 · ADR-012 · D-ROLE-09): the branch
// QR codes of the fixture Manager and the positions of B1 and B3 (spec "At the door": B3 16.8, 96.15).
describe('fixture 330-attendance-clock (add-attendance-clock task 1.2)', () => {
  const qrGrants = () =>
    prisma.$queryRaw<
      { code: string; permission: string; scope: number; branches: string | null }[]
    >`
      SELECT e.employee_code AS code, p.code AS permission, er.scope_type AS scope,
             string_agg(b.code, ',' ORDER BY b.code) AS branches
      FROM employee_roles er
      JOIN employees e ON e.id = er.employee_id
      JOIN role_permissions rp ON rp.role_id = er.role_id
      JOIN permissions p ON p.id = rp.permission_id
      LEFT JOIN employee_role_branches erb ON erb.employee_role_id = er.id
      LEFT JOIN branches b ON b.id = erb.branch_id
      WHERE e.employee_code IN ('E002', 'E003', 'E004') AND er.revoked_at IS NULL
        AND p.module = 'attendance_qr'
      GROUP BY e.employee_code, p.code, er.scope_type ORDER BY e.employee_code, p.code`;

  it('Ma Hnin holds view and create for B3, Ko Zaw for B1; Ko Aung and nobody holds delete', async () => {
    await runSeed(t.app, FIXTURES);
    expect(await qrGrants()).toStrictEqual([
      { code: 'E002', permission: 'attendance_qr.create', scope: 2, branches: 'B3' },
      { code: 'E002', permission: 'attendance_qr.view', scope: 2, branches: 'B3' },
      { code: 'E003', permission: 'attendance_qr.create', scope: 2, branches: 'B1' },
      { code: 'E003', permission: 'attendance_qr.view', scope: 2, branches: 'B1' },
    ]);
  });

  it('B1 and B3 get their position and radius 100, B2 none; a second run changes nothing', async () => {
    const read = () =>
      prisma.$queryRaw<
        { code: string; latitude: string | null; longitude: string | null; radius: number | null }[]
      >`
        SELECT code, latitude::text AS latitude, longitude::text AS longitude,
               location_radius_meters AS radius
        FROM branches WHERE code IN ('B1', 'B2', 'B3') ORDER BY code`;
    await runSeed(t.app, FIXTURES);
    const first = await read();
    await runSeed(t.app, FIXTURES);
    expect(await read()).toStrictEqual(first);
    expect(first).toStrictEqual([
      { code: 'B1', latitude: '16.7800000', longitude: '96.1600000', radius: 100 },
      { code: 'B2', latitude: null, longitude: null, radius: null },
      { code: 'B3', latitude: '16.8000000', longitude: '96.1500000', radius: 100 },
    ]);
  });
});

// add-service-prices task 1.3 — services-pricing "Price management needs the three price codes" (Part 2 §12 ·
// ADR-012 · fixture module 140): Ma Hnin holds price.view for B3 and Ko Zaw for B1, Ko Aung nothing; a Manager
// role created before the code gets the link once.
describe('add-service-prices · services-pricing · fixture module 140', () => {
  const priceGrants = () =>
    prisma.$queryRaw<
      { code: string; permission: string; scope: number; branches: string | null }[]
    >`
      SELECT e.employee_code AS code, p.code AS permission, er.scope_type AS scope,
             string_agg(b.code, ',' ORDER BY b.code) AS branches
      FROM employee_roles er
      JOIN employees e ON e.id = er.employee_id
      JOIN role_permissions rp ON rp.role_id = er.role_id
      JOIN permissions p ON p.id = rp.permission_id
      LEFT JOIN employee_role_branches erb ON erb.employee_role_id = er.id
      LEFT JOIN branches b ON b.id = erb.branch_id
      WHERE e.employee_code IN ('E002', 'E003', 'E004') AND er.revoked_at IS NULL
        AND p.module = 'price'
      GROUP BY e.employee_code, p.code, er.scope_type ORDER BY e.employee_code, p.code`;

  it('Scenario: The fixture Manager — price.view for B3 and for B1 only', async () => {
    await runSeed(t.app, FIXTURES);
    expect(await priceGrants()).toStrictEqual([
      { code: 'E002', permission: 'price.view', scope: 2, branches: 'B3' },
      { code: 'E003', permission: 'price.view', scope: 2, branches: 'B1' },
    ]);
  });

  it('module 140 gives price.view to a Manager role created before it, once', async () => {
    // hard-delete: CG-TEST-09 — a Manager role as a build before the price codes left it
    await prisma.$executeRaw`DELETE FROM role_permissions rp USING roles r, permissions p
      WHERE rp.role_id = r.id AND rp.permission_id = p.id AND r.name_en = 'Manager'
        AND p.module = 'price'`;
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    const rows = await prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'price' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;
    expect(rows).toStrictEqual([{ role: 'Manager', code: 'price.view' }]);
  });
});

// add-cash-outs-returns task 1.8 — fixture module 240 (design D3): the five cash-out codes on a Manager role
// created before this change. The refusal under APP_ENV=production is the seed guard's, for every module:
// seed-guard.test.ts.
describe('fixture 240-cashout-grants (add-cash-outs-returns task 1.8)', () => {
  const cashoutLinks = () =>
    prisma.$queryRaw<{ role: string; code: string }[]>`
      SELECT r.name_en AS role, p.code FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'cashout' AND r.name_en IN ('Manager', 'Barber')
      ORDER BY r.name_en, p.code`;

  it('leaves a fresh database as the base seed made it, and a second run adds nothing', async () => {
    await runSeed(t.app, FIXTURES);
    const first = await cashoutLinks();
    await runSeed(t.app, FIXTURES);
    expect(await cashoutLinks()).toStrictEqual(first);
    expect(first).toStrictEqual([
      { role: 'Manager', code: 'cashout.create' },
      { role: 'Manager', code: 'cashout.delete' },
      { role: 'Manager', code: 'cashout.return' },
      { role: 'Manager', code: 'cashout.update' },
      { role: 'Manager', code: 'cashout.view' },
    ]);
  });

  it('gives the codes to a Manager role created before this change, once', async () => {
    // hard-delete: CG-TEST-09 — the links of a role created before this change, so the module adds them again
    await prisma.role_permissions.deleteMany({
      where: { permissions: { module: 'cashout' }, roles: { name_en: 'Manager' } },
    });
    expect(await cashoutLinks()).toStrictEqual([]);
    await runSeed(t.app, FIXTURES);
    await runSeed(t.app, FIXTURES);
    expect(await cashoutLinks()).toHaveLength(5);
  });
});
