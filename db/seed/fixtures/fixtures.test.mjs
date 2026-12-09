import { describe, expect, it } from 'vitest';

import { BRANCHES, COMPANY } from './010-organization.mjs';
import { JOIN_DATE, PEOPLE } from './020-people.mjs';
import { ASSIGNMENTS, EFFECTIVE_FROM as BRANCH_FROM } from './030-access.mjs';
import { BARBER_PRICES, CATEGORY, SERVICES } from './040-services.mjs';
import {
  BRANCH as COLOUR_BRANCH,
  ELIGIBLE as COLOUR_ELIGIBLE,
  FIRST_ROW as COLOUR_FIRST_ROW,
  GROUPS as COLOUR_GROUPS,
  MINUTES as COLOUR_MINUTES,
  SERVICE as COLOUR_SERVICE,
  VARIANTS as COLOUR_VARIANTS,
} from './110-hair-colour.mjs';
import { FIRST_ROW as PRICE_GRANT_ROW, GRANTS as PRICE_GRANTS } from './140-price-grants.mjs';
import {
  FIRST_ROW as LEAVE_GRANT_ROW,
  GRANTS as LEAVE_GRANTS,
  seed as seedLeaveGrants,
} from './160-leave-grants.mjs';
import {
  FIRST_ROW as ATTENDANCE_RECORDS_GRANT_ROW,
  GRANTS as ATTENDANCE_RECORDS_GRANTS,
  seed as seedAttendanceRecordsGrants,
} from './340-attendance-grants.mjs';
import {
  FIRST_ROW as AUDIT_GRANT_ROW,
  GRANTS as AUDIT_GRANTS,
  seed as seedAuditGrants,
} from './350-audit-grants.mjs';
import {
  FIRST_ROW as COMMISSION_FIRST_ROW,
  GRANTS as COMMISSION_GRANTS,
  seed as seedCommissionRoles,
} from './320-commission-plans.mjs';
import { LEAVE_TYPES, seed as seedLeaveTypes } from './150-leave-types.mjs';
import {
  CATEGORIES as PRODUCT_CATEGORIES,
  FIRST_ROW as PRODUCT_GRANT_ROW,
  GRANTS as PRODUCT_GRANTS,
  PRODUCTS,
  REASONS,
  SUPPLIERS,
  seed as seedProductCatalogue,
} from './190-product-catalogue.mjs';
import {
  FIRST_ROW as SERVICE_GRANT_ROW,
  GRANTS as SERVICE_GRANTS,
} from './100-part2-service-grants.mjs';
import {
  FIRST_ROW as ELIGIBILITY_GRANT_ROW,
  GRANTS as ELIGIBILITY_GRANTS,
} from './130-eligibility-grants.mjs';
import {
  FIRST_ROW as CUSTOMER_FIRST_ROW,
  GRANTS as CUSTOMER_GRANTS,
} from './170-customer-grants.mjs';
import {
  FIRST_ROW as BOOKING_GRANT_ROW,
  GRANTS as BOOKING_GRANTS,
  seed as seedBookingGrants,
} from './180-booking-grants.mjs';
import {
  FIRST_ROW as PURCHASE_GRANT_ROW,
  GRANTS as PURCHASE_GRANTS,
  seed as seedPurchaseGrants,
} from './210-purchase-grants.mjs';
import {
  FIRST_ROW as STOCK_GRANT_ROW,
  GRANTS as STOCK_GRANTS,
  seed as seedStockGrants,
} from './200-stock-grants.mjs';
import {
  FIRST_ROW as TRANSFER_GRANT_ROW,
  GRANTS as TRANSFER_GRANTS,
  seed as seedTransferGrants,
} from './220-transfer-grants.mjs';
import {
  FIRST_ROW as CASHOUT_GRANT_ROW,
  GRANTS as CASHOUT_GRANTS,
  seed as seedCashoutGrants,
} from './240-cashout-grants.mjs';
import {
  FIRST_ROW as COUNT_GRANT_ROW,
  GRANTS as COUNT_GRANTS,
  seed as seedCountGrants,
} from './230-count-grants.mjs';
import {
  EFFECTIVE_FROM as PATTERN_FROM,
  PATTERN_ROWS,
  PATTERNS,
} from './300-schedule-patterns.mjs';
import {
  FIRST_ROW as SCHEDULE_GRANT_ROW,
  GRANTS as SCHEDULE_GRANTS,
} from './310-schedule-grants.mjs';
import {
  BRANCH_POSITIONS,
  FIRST_ROW as ATTENDANCE_GRANT_ROW,
  GRANTS as ATTENDANCE_GRANTS,
  RADIUS_METERS,
  seed as seedAttendanceClock,
} from './330-attendance-clock.mjs';
import {
  BARBER_PART4_CODES,
  MANAGER_PART4_CODES,
} from '../../../packages/shared/src/permissions/seed-codes.ts';
import { FIXTURE_IDS } from '../../../packages/shared/src/testing/fixture-ids.ts';

// add-foundation-auth-access tasks 3.7 and 3.8 — the fixture modules hold exactly the rows of
// docs/plan/spec-fixtures.md §1–§3 and design D16.
describe('fixture 010-organization (task 3.7)', () => {
  it('names the company and the three branches as fixtures §1', () => {
    expect(COMPANY).toStrictEqual({ name_en: 'Point Barbershop', name_mm: 'ပွိုင့် ဘာဘာရှော့' });
    expect(BRANCHES.map(({ code, name_en, name_mm }) => [code, name_en, name_mm])).toStrictEqual([
      ['B1', 'Point 1.0', 'ပွိုင့် ၁.၀'],
      ['B2', 'Point 2.0', 'ပွိုင့် ၂.၀'],
      ['B3', 'Point 3.0', 'ပွိုင့် ၃.၀'],
    ]);
    for (const { code } of BRANCHES) expect(code).toMatch(/^[A-Z0-9]{1,10}$/);
  });
});

describe('fixture 020-people (task 3.7)', () => {
  it('has the nine codes, e-mail addresses and statuses of fixtures §2', () => {
    expect(PEOPLE.map((p) => [p.code, p.email, p.user_status, p.employee_status])).toStrictEqual([
      ['E001', 'kyawzin@point.test', 1, 1],
      ['E002', 'hnin@point.test', 1, 1],
      ['E003', 'zaw@point.test', 1, 1],
      ['E004', 'aung@point.test', 1, 1],
      ['E005', 'min@point.test', 1, 1],
      ['E006', 'htet@point.test', 1, 1],
      ['E007', 'thura@point.test', 1, 1],
      ['E008', 'thida@point.test', 2, 1],
      ['E009', 'naing@point.test', 0, 0],
    ]);
    expect(PEOPLE.map((p) => p.name_en)).toStrictEqual([
      'U Kyaw Zin',
      'Ma Hnin',
      'Ko Zaw',
      'Ko Aung',
      'Ko Min',
      'Ko Htet',
      'Ko Thura',
      'Ma Thida',
      'Ko Naing',
    ]);
    expect(JOIN_DATE).toBe('2026-09-01');
    expect(new Set(PEOPLE.map((p) => p.user_id)).size).toBe(9);
    expect(new Set(PEOPLE.map((p) => p.employee_id)).size).toBe(9);
  });
});

describe('fixture 030-access (task 3.7)', () => {
  it('assigns branches and roles as design D16', () => {
    expect(
      ASSIGNMENTS.map((a) => [a.code, a.branches.join(','), a.role, a.scope, a.endedOn ?? null]),
    ).toStrictEqual([
      ['E001', 'B1,B2,B3', 'Admin', 1, null],
      ['E002', 'B3', 'Manager', 2, null],
      ['E003', 'B1', 'Manager', 2, null],
      ['E004', 'B3', 'Barber', 2, null],
      ['E005', 'B3', 'Barber', 2, null],
      ['E006', 'B1', 'Barber', 2, null],
      ['E007', 'B2', 'Barber', 2, null],
      ['E008', 'B3', null, null, null],
      ['E009', 'B3', 'Barber', 2, '2026-09-30'],
    ]);
    expect(BRANCH_FROM).toBe('2026-09-01');
  });
});

describe('fixture 040-services (task 3.8)', () => {
  it('has the category, the three services, their durations and prices of fixtures §3', () => {
    expect(CATEGORY).toMatchObject({ name_en: 'Services', name_mm: 'ဝန်ဆောင်မှု' });
    expect(SERVICES.map((s) => [s.name_en, s.name_mm, s.minutes, s.prices])).toStrictEqual([
      ['Haircut', 'ဆံပင်ညှပ်', 30, { B1: 6000, B2: 7000, B3: 8000 }],
      ['Shave', 'မုတ်ဆိတ်ရိတ်', 15, { B1: 3000, B2: 3000, B3: 3000 }],
      ['Hair wash', 'ခေါင်းလျှော်', 10, { B1: 2000, B2: 2000, B3: 2000 }],
    ]);
    expect(BARBER_PRICES).toStrictEqual([
      { employee: 'E004', service: 'HAIRCUT', branch: 'B3', amount: 10000 },
    ]);
  });

  it('prices are whole kyats', () => {
    for (const s of SERVICES) {
      for (const amount of Object.values(s.prices)) expect(Number.isSafeInteger(amount)).toBe(true);
    }
  });
});

// add-schedule-patterns task 1.6 — the weekly patterns of docs/plan/spec-fixtures.md §10.1 (module 300)
// and the schedule codes on the fixture Manager role (module 310). Who holds the codes on a seeded
// database: apps/api/test/dev-seed.int.test.ts.
describe('fixture 300-schedule-patterns (task 1.6)', () => {
  const weekly = (code) =>
    PATTERN_ROWS.filter((row) => row.code === code).map(
      (row) => `${row.day} ${row.branch} ${row.start}-${row.end}`,
    );

  it('holds the six patterns of §10.1, every one from 01/Sep/2026', () => {
    expect(PATTERNS.map((pattern) => pattern.code)).toStrictEqual([
      'E004',
      'E005',
      'E002',
      'E001',
      'E006',
      'E007',
    ]);
    expect(PATTERN_FROM).toBe('2026-09-01');
  });

  it('Ko Aung, Ko Min, Ko Htet and Ko Thura work Monday – Saturday; Sunday is a day off', () => {
    expect(weekly('E004')).toStrictEqual([1, 2, 3, 4, 5, 6].map((day) => `${day} B3 09:00-21:00`));
    expect(weekly('E005')).toStrictEqual([1, 2, 3, 4, 5, 6].map((day) => `${day} B3 10:00-20:00`));
    expect(weekly('E006')).toStrictEqual([1, 2, 3, 4, 5, 6].map((day) => `${day} B1 09:00-21:00`));
    expect(weekly('E007')).toStrictEqual([1, 2, 3, 4, 5, 6].map((day) => `${day} B2 09:00-21:00`));
  });

  it('Ma Hnin works Monday – Friday at B3, 9:00 AM – 6:00 PM', () => {
    expect(weekly('E002')).toStrictEqual([1, 2, 3, 4, 5].map((day) => `${day} B3 09:00-18:00`));
  });

  it('U Kyaw Zin works Mondays only: B1 until 1:00 PM, B3 from 2:00 PM (the 60-minute gap)', () => {
    expect(weekly('E001')).toStrictEqual(['1 B1 09:00-13:00', '1 B3 14:00-18:00']);
  });

  it('Ma Thida and Ko Naing have no pattern; 31 rows in all (6 + 6 + 5 + 2 + 6 + 6)', () => {
    expect(weekly('E008')).toStrictEqual([]);
    expect(weekly('E009')).toStrictEqual([]);
    expect(PATTERN_ROWS).toHaveLength(31);
  });
});

describe('fixture 310-schedule-grants (task 1.6)', () => {
  it('gives the fixture Manager role the four schedule codes; the Barber role none', () => {
    expect(SCHEDULE_GRANTS).toStrictEqual([
      {
        role: 'Manager',
        codes: ['schedule.view', 'schedule.create', 'schedule.update', 'schedule.delete'],
      },
    ]);
  });

  it('numbers its role_permissions rows after the rows of module 090', () => {
    expect(SCHEDULE_GRANT_ROW).toBeGreaterThan(
      MANAGER_PART4_CODES.length + BARBER_PART4_CODES.length,
    );
  });
});

// add-leave-types task 1.7 — the three development leave types of docs/plan/spec-fixtures.md §10.3
// (module 150 · design D3). The rows on a seeded database: apps/api/test/dev-seed.int.test.ts.
describe('fixture 150-leave-types (add-leave-types task 1.7)', () => {
  it('holds Paid leave, Sick leave and Unpaid leave of §10.3 with their paid flag', () => {
    expect(LEAVE_TYPES.map((type) => [type.name_en, type.name_mm, type.is_paid])).toStrictEqual([
      ['Paid leave', 'လစာရခွင့်', true],
      ['Sick leave', 'ဆေးခွင့်', false],
      ['Unpaid leave', 'လစာမဲ့ခွင့်', false],
    ]);
  });

  it('writes each with its fixed id, the company, its position 1 – 3 and status 1 ACTIVE', async () => {
    const written = [];
    const db = {
      query: async (_sql, values) => {
        written.push(values);
      },
    };
    await seedLeaveTypes(db, { companyId: 'company' });
    const ids = FIXTURE_IDS.leaveTypes;
    expect(written).toStrictEqual([
      [ids.PAID_LEAVE, 'company', 'လစာရခွင့်', 'Paid leave', true, 1, 1],
      [ids.SICK_LEAVE, 'company', 'ဆေးခွင့်', 'Sick leave', false, 2, 1],
      [ids.UNPAID_LEAVE, 'company', 'လစာမဲ့ခွင့်', 'Unpaid leave', false, 3, 1],
    ]);
    expect(new Set(Object.values(ids)).size).toBe(3);
  });
});

// add-service-catalogue task 1.4 — module 100 adds the Part 2 service codes to the fixture Manager role
// (Part 2 §12 · design D3); dev-seed.int.test.ts runs it on a database whose Manager role lacks them.
describe('fixture 100-part2-service-grants (add-service-catalogue task 1.4)', () => {
  it('gives the Manager service.view and service.update; the Barber role none', () => {
    expect(SERVICE_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['service.view', 'service.update']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own, apart from modules 090, 170 and 310', () => {
    expect(SERVICE_GRANT_ROW).toBe(10001);
    expect(SERVICE_GRANT_ROW).toBeGreaterThan(
      MANAGER_PART4_CODES.length + BARBER_PART4_CODES.length,
    );
    expect(SERVICE_GRANT_ROW + SERVICE_GRANTS[0].codes.length).toBeLessThan(CUSTOMER_FIRST_ROW);
  });
});

// add-customer-management task 1.3 — module 170 adds the Part 3 customer codes (Part 3 §7 · owner #9 ·
// spec-fixtures §9); dev-seed.int.test.ts runs it on a database whose roles lack them.
describe('fixture 170-customer-grants (add-customer-management task 1.3)', () => {
  it('gives the Manager view / create / update and the Barber view / create, never delete', () => {
    expect(CUSTOMER_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['customer.view', 'customer.create', 'customer.update']],
      ['Barber', ['customer.view', 'customer.create']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (17001 …)', () => {
    expect(CUSTOMER_FIRST_ROW).toBe(17001);
  });
});

// add-staff-booking task 1.3 — module 180 adds the Part 3 booking codes (Part 3 §7 · owner #9 · spec-fixtures §9):
// the Manager the four, the Barber `booking.view`; dev-seed.int.test.ts runs it on a database whose roles lack them.
describe('fixture 180-booking-grants (add-staff-booking task 1.3)', () => {
  it('gives the Manager the four booking codes and the Barber booking.view only', () => {
    expect(BOOKING_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['booking.view', 'booking.create', 'booking.update', 'booking.delete']],
      ['Barber', ['booking.view']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (18001 …), after module 170', () => {
    expect(BOOKING_GRANT_ROW).toBe(18001);
    const customerLinks = CUSTOMER_GRANTS.reduce((total, grant) => total + grant.codes.length, 0);
    expect(BOOKING_GRANT_ROW).toBeGreaterThan(CUSTOMER_FIRST_ROW + customerLinks);
  });

  it('writes one link per code, each once, with a row id of its own', async () => {
    const ids = [];
    const db = {
      query: async (sql, values) => {
        expect(sql).toContain('INSERT INTO role_permissions');
        ids.push(values[0]);
      },
    };
    await seedBookingGrants(db, { companyId: 'company' });
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });
});

// add-option-services task 1.4 — Hair colour of docs/plan/spec-fixtures.md §9 · design D3 (module 110). The rows
// it writes are counted in apps/api/test/dev-seed.int.test.ts.
describe('fixture 110-hair-colour (add-option-services task 1.4)', () => {
  it('is Hair colour at B3 for 90 minutes with Colour (Black, Brown) and Length (Short, Medium, Long)', () => {
    expect(COLOUR_SERVICE).toStrictEqual({
      key: 'HAIR_COLOUR',
      name_en: 'Hair colour',
      name_mm: 'ဆံပင်ဆေးဆိုး',
    });
    expect(COLOUR_BRANCH).toBe('B3');
    expect(COLOUR_MINUTES).toBe(90);
    expect(
      COLOUR_GROUPS.map((group) => [
        group.name_en,
        group.name_mm,
        group.values.map((value) => `${value.name_en} / ${value.name_mm}`),
      ]),
    ).toStrictEqual([
      ['Colour', 'အရောင်', ['Black / အနက်', 'Brown / အညို']],
      ['Length', 'အရှည်', ['Short / တို', 'Medium / အလယ်အလတ်', 'Long / ရှည်']],
    ]);
  });

  it('prices five of the six combinations; Brown · Long is not sold', () => {
    expect(
      COLOUR_VARIANTS.map((variant) => [variant.values.join(' · '), variant.price]),
    ).toStrictEqual([
      ['BLACK · SHORT', 25000],
      ['BLACK · MEDIUM', 30000],
      ['BLACK · LONG', 35000],
      ['BROWN · SHORT', 28000],
      ['BROWN · MEDIUM', 33000],
      ['BROWN · LONG', null],
    ]);
  });

  it('is done by Ko Aung and Ko Min, in a block of row numbers of its own (11001 …)', () => {
    expect(COLOUR_ELIGIBLE).toStrictEqual(['E004', 'E005']);
    expect(COLOUR_FIRST_ROW).toBe(11001);
  });

  it('has an id for every group, value and variant, none shared with another row', () => {
    const ids = [
      FIXTURE_IDS.services.HAIR_COLOUR,
      ...Object.values(FIXTURE_IDS.hairColour.groups),
      ...Object.values(FIXTURE_IDS.hairColour.values),
      ...Object.values(FIXTURE_IDS.hairColour.variants),
    ];
    expect(ids).toHaveLength(14);
    expect(new Set(ids).size).toBe(14);
    expect(COLOUR_VARIANTS.every((variant) => FIXTURE_IDS.hairColour.variants[variant.key])).toBe(
      true,
    );
  });
});

// add-product-catalogue task 1.6 — module 190: the scenario rows of design D3 and the two Manager codes of
// Part 6 §10; dev-seed.int.test.ts runs it on a database.
describe('fixture 190-product-catalogue (add-product-catalogue task 1.6)', () => {
  it('holds the three categories, three products, the supplier and the three reasons of design D3', () => {
    expect(PRODUCT_CATEGORIES.map((c) => c.name_en)).toStrictEqual([
      'Styling',
      'Hair colour',
      'Hair care',
    ]);
    expect(
      PRODUCTS.map((p) => [
        p.name_en,
        p.category,
        p.sku,
        p.is_sellable,
        p.sell_price_amount,
        p.threshold,
      ]),
    ).toStrictEqual([
      ['Pomade', 'STYLING', 'PMD-001', true, 12000, 3],
      ['Hair colour black', 'HAIR_COLOUR', 'HC-BLK', false, null, 2],
      ['Shampoo', 'HAIR_CARE', null, false, null, 2],
    ]);
    expect(SUPPLIERS.map((s) => [s.name, s.phone])).toStrictEqual([
      ['Shwe Hla Trading', '09 450 000 222'],
    ]);
    expect(REASONS.map((r) => r.name_en)).toStrictEqual(['Damaged', 'Lost', 'Entry error']);
  });

  it('gives every row an id of its own, the product rows in the right category', () => {
    const ids = [
      ...Object.values(FIXTURE_IDS.productCategories),
      ...Object.values(FIXTURE_IDS.products),
      ...Object.values(FIXTURE_IDS.suppliers),
      ...Object.values(FIXTURE_IDS.stockAdjustmentReasons),
    ];
    expect(new Set(ids).size).toBe(10);
    for (const product of PRODUCTS) {
      expect(Object.keys(FIXTURE_IDS.productCategories)).toContain(product.category);
    }
  });

  it('writes the 10 rows once each with the company and the fixed ids', async () => {
    const written = [];
    const db = {
      query: async (sql, values) => {
        written.push([sql.trim().split(/\s+/).slice(2, 3)[0], values[0]]);
      },
    };
    await seedProductCatalogue(db, { companyId: 'company' });
    const tables = written.map(([table]) => table);
    expect(tables.filter((t) => t === 'product_categories')).toHaveLength(3);
    expect(tables.filter((t) => t === 'products')).toHaveLength(3);
    expect(tables.filter((t) => t === 'suppliers')).toHaveLength(1);
    expect(tables.filter((t) => t === 'stock_adjustment_reasons')).toHaveLength(3);
  });

  it('gives the Manager product.view and supplier.view; the Barber role none', () => {
    expect(PRODUCT_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['product.view', 'supplier.view']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (19001 …)', () => {
    expect(PRODUCT_GRANT_ROW).toBe(19001);
    expect(PRODUCT_GRANT_ROW).toBeGreaterThan(SERVICE_GRANT_ROW + SERVICE_GRANTS[0].codes.length);
  });
});

// add-commission-plans task 1.9 — module 320: the two test roles of design D10; the seed Manager and Barber
// get nothing. dev-seed.int.test.ts runs it on a database.
describe('fixture 320-commission-plans (add-commission-plans task 1.9)', () => {
  it('holds "Commission editor" with the five codes and "Commission viewer" with commission.view', () => {
    expect(COMMISSION_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      [
        'Commission editor',
        [
          'commission.view',
          'commission.create',
          'commission.update',
          'commission.delete',
          'commission.assign',
        ],
      ],
      ['Commission viewer', ['commission.view']],
    ]);
  });

  it('writes the two roles with their fixed ids and six role links', async () => {
    const written = [];
    const db = {
      query: async (sql, values) => {
        written.push([sql.trim().split(/\s+/)[2], values[0]]);
      },
    };
    await seedCommissionRoles(db, { companyId: 'company' });
    expect(written.filter(([table]) => table === 'roles')).toStrictEqual([
      ['roles', FIXTURE_IDS.roles.COMMISSION_EDITOR],
      ['roles', FIXTURE_IDS.roles.COMMISSION_VIEWER],
    ]);
    expect(written.filter(([table]) => table === 'role_permissions')).toHaveLength(6);
  });

  it('numbers its role_permissions rows in a block of its own (32001 ...)', () => {
    expect(COMMISSION_FIRST_ROW).toBe(32001);
    expect(COMMISSION_FIRST_ROW).toBeGreaterThan(PRODUCT_GRANT_ROW + 2);
  });
});

// add-service-eligibility task 1.3 — module 130 adds the Part 2 eligibility codes to the fixture Manager
// role (Part 2 §12 · design D3); dev-seed.int.test.ts runs it on a database whose Manager role lacks them.
describe('fixture 130-eligibility-grants (add-service-eligibility task 1.3)', () => {
  it('gives the Manager eligibility.view and eligibility.update; the Barber role none', () => {
    expect(ELIGIBILITY_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['eligibility.view', 'eligibility.update']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own, between modules 100 and 170', () => {
    expect(ELIGIBILITY_GRANT_ROW).toBe(13001);
    expect(ELIGIBILITY_GRANT_ROW).toBeGreaterThan(
      SERVICE_GRANT_ROW + SERVICE_GRANTS[0].codes.length,
    );
    expect(ELIGIBILITY_GRANT_ROW + ELIGIBILITY_GRANTS[0].codes.length).toBeLessThan(
      CUSTOMER_FIRST_ROW,
    );
  });
});

// add-stock-levels-usage task 1.6 — module 200: the four stock codes on the Manager role and `stock.usage`
// on the Barber role (Part 6 §10 · design D3); dev-seed.int.test.ts runs it on a database.
describe('fixture 200-stock-grants (add-stock-levels-usage task 1.6)', () => {
  it('gives the Manager the four stock codes and the Barber stock.usage', () => {
    expect(STOCK_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['stock.view', 'stock.update', 'stock.usage', 'stock.adjust']],
      ['Barber', ['stock.usage']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (20001 …), clear of module 190', () => {
    expect(STOCK_GRANT_ROW).toBe(20001);
    expect(STOCK_GRANT_ROW).toBeGreaterThan(PRODUCT_GRANT_ROW + PRODUCT_GRANTS[0].codes.length);
  });

  it('writes one link per code, each once, with a row id of its own', async () => {
    const ids = [];
    const db = {
      query: async (sql, values) => {
        expect(sql).toContain('INSERT INTO role_permissions');
        ids.push(values[0]);
      },
    };
    await seedStockGrants(db, { companyId: 'company' });
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });
});

// add-service-prices task 1.3 — fixture module 140 (Part 2 §12 · ADR-012 · spec-fixtures §2): `price.view` on
// the fixture Manager role, nothing on the Barber role. Ma Hnin holds it for B3 and Ko Zaw for B1 through
// their Manager grants; the rows on a seeded database: apps/api/test/dev-seed.int.test.ts.
describe('fixture 140-price-grants (add-service-prices task 1.3)', () => {
  it('gives the fixture Manager role price.view and nothing else; the Barber role none', () => {
    expect(PRICE_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['price.view']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (14001 …)', () => {
    expect(PRICE_GRANT_ROW).toBe(14001);
  });
});

// add-stock-transfers task 1.5 — module 220: the six transfer codes on the Manager role (Part 6 §10 · design D9);
// dev-seed.int.test.ts runs it on a database.
describe('fixture 220-transfer-grants (add-stock-transfers task 1.5)', () => {
  it('gives the Manager the six transfer codes and the Barber none', () => {
    expect(TRANSFER_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      [
        'Manager',
        [
          'transfer.view',
          'transfer.create',
          'transfer.update',
          'transfer.delete',
          'transfer.send',
          'transfer.receive',
        ],
      ],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (22001 …), clear of module 200', () => {
    expect(TRANSFER_GRANT_ROW).toBe(22001);
    expect(TRANSFER_GRANT_ROW).toBeGreaterThan(STOCK_GRANT_ROW + STOCK_GRANTS[0].codes.length);
  });

  it('writes one link per code, each once, with a row id of its own', async () => {
    const ids = [];
    const db = {
      query: async (sql, values) => {
        expect(sql).toContain('INSERT INTO role_permissions');
        ids.push(values[0]);
      },
    };
    await seedTransferGrants(db, { companyId: 'company' });
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
  });
});

// add-attendance-clock task 1.2 — fixture module 330: the two branch QR codes on the fixture Manager
// role and the positions of B1 and B3 (B2 stays without). Who holds the codes on a seeded database:
// apps/api/test/dev-seed.int.test.ts.
describe('fixture 330-attendance-clock (add-attendance-clock task 1.2)', () => {
  it('gives the Manager attendance_qr.view and attendance_qr.create — not delete; the Barber none', () => {
    expect(ATTENDANCE_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['attendance_qr.view', 'attendance_qr.create']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (33001 …)', () => {
    expect(ATTENDANCE_GRANT_ROW).toBe(33001);
    expect(ATTENDANCE_GRANT_ROW).toBeGreaterThan(
      SCHEDULE_GRANT_ROW + SCHEDULE_GRANTS[0].codes.length,
    );
  });

  it('puts B1 at 16.7800000, 96.1600000 and B3 at 16.8000000, 96.1500000 with radius 100; B2 has none', () => {
    expect(
      BRANCH_POSITIONS.map(({ code, latitude, longitude }) => [code, latitude, longitude]),
    ).toStrictEqual([
      ['B1', '16.7800000', '96.1600000'],
      ['B3', '16.8000000', '96.1500000'],
    ]);
    expect(RADIUS_METERS).toBe(100);
  });

  it('writes a position only where the branch has none, so a second run changes nothing', async () => {
    const sql = [];
    const db = { query: async (text) => void sql.push(text) };
    await seedAttendanceClock(db, { companyId: 'company' });
    const updates = sql.filter((text) => text.includes('UPDATE branches'));
    expect(updates).toHaveLength(2);
    for (const text of updates) expect(text).toContain('latitude IS NULL AND longitude IS NULL');
  });
});

// add-purchases task 1.5 — module 210: the four CRUD purchase codes on the Manager role (Part 6 §10 · design D13 ·
// owner D2: not `purchase.post`); dev-seed.int.test.ts runs it on a database.
describe('fixture 210-purchase-grants (add-purchases task 1.5)', () => {
  it('gives the Manager the four CRUD purchase codes, not purchase.post, and the Barber none', () => {
    expect(PURCHASE_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['purchase.view', 'purchase.create', 'purchase.update', 'purchase.delete']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (21001 …), clear of module 200', () => {
    expect(PURCHASE_GRANT_ROW).toBe(21001);
    expect(PURCHASE_GRANT_ROW).toBeGreaterThan(STOCK_GRANT_ROW + STOCK_GRANTS[0].codes.length);
  });

  it('writes one link per code, each once, with a row id of its own', async () => {
    const ids = [];
    const db = {
      query: async (sql, values) => {
        expect(sql).toContain('INSERT INTO role_permissions');
        ids.push(values[0]);
      },
    };
    await seedPurchaseGrants(db, { companyId: 'company' });
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
  });
});

// add-stock-counts task 1.5 — module 230: `stock.count` on the Manager role (Part 6 §10 · design D3);
// dev-seed.int.test.ts runs it on a database.
describe('fixture 230-count-grants (add-stock-counts task 1.5)', () => {
  it('gives the Manager stock.count and the Barber nothing', () => {
    expect(COUNT_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['stock.count']],
    ]);
  });

  it('numbers its role_permissions row in a block of its own (23001), clear of module 220', () => {
    expect(COUNT_GRANT_ROW).toBe(23001);
    expect(COUNT_GRANT_ROW).toBeGreaterThan(TRANSFER_GRANT_ROW + TRANSFER_GRANTS[0].codes.length);
  });

  it('writes one link, once, with a row id of its own', async () => {
    const ids = [];
    const db = {
      query: async (sql, values) => {
        expect(sql).toContain('INSERT INTO role_permissions');
        ids.push(values[0]);
      },
    };
    await seedCountGrants(db, { companyId: 'company' });
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe(undefined);
  });
});

// add-cash-outs-returns task 1.8 — module 240: the five cash-out codes on the Manager role (Part 7 §10 ·
// design D3); dev-seed.int.test.ts runs it on a database.
describe('fixture 240-cashout-grants (add-cash-outs-returns task 1.8)', () => {
  it('gives the Manager the five cashout codes and the Barber none', () => {
    expect(CASHOUT_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      [
        'Manager',
        ['cashout.view', 'cashout.create', 'cashout.update', 'cashout.delete', 'cashout.return'],
      ],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (24001 ...), clear of module 230', () => {
    expect(CASHOUT_GRANT_ROW).toBe(24001);
    expect(CASHOUT_GRANT_ROW).toBeGreaterThan(STOCK_GRANT_ROW + STOCK_GRANTS[0].codes.length);
  });

  it('writes one link per code, each once, with a row id of its own', async () => {
    const ids = [];
    const db = {
      query: async (sql, values) => {
        expect(sql).toContain('INSERT INTO role_permissions');
        ids.push(values[0]);
      },
    };
    await seedCashoutGrants(db, { companyId: 'company' });
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });
});

// add-leave-requests task 1.2 — module 160: the five leave codes on the Manager role (Part 2 §12 · design D1 ·
// D-ROLE-09); dev-seed.int.test.ts runs it on a database.
describe('fixture 160-leave-grants (add-leave-requests task 1.2)', () => {
  it('gives the Manager the five leave codes, leave.approve among them, and the Barber none', () => {
    expect(LEAVE_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['leave.view', 'leave.create', 'leave.update', 'leave.delete', 'leave.approve']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (16001 …), clear of modules 140 and 170', () => {
    expect(LEAVE_GRANT_ROW).toBe(16001);
    expect(LEAVE_GRANT_ROW).toBeGreaterThan(PRICE_GRANT_ROW + PRICE_GRANTS[0].codes.length);
    expect(LEAVE_GRANT_ROW + LEAVE_GRANTS[0].codes.length).toBeLessThan(CUSTOMER_FIRST_ROW);
  });

  it('writes one link per code, each once, with a row id of its own', async () => {
    const ids = [];
    const db = {
      query: async (sql, values) => {
        expect(sql).toContain('INSERT INTO role_permissions');
        ids.push(values[0]);
      },
    };
    await seedLeaveGrants(db, { companyId: 'company' });
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });
});

// add-attendance-records task 1.2 — module 340: the four attendance codes on the Manager role (Part 5 §14 ·
// design D1 · D-ROLE-09); dev-seed.int.test.ts runs it on a database. The spec's number 330 went to
// add-attendance-clock first.
describe('fixture 340-attendance-grants (add-attendance-records task 1.2)', () => {
  it('gives the Manager the four attendance codes, attendance.resolve among them, and the Barber none', () => {
    expect(ATTENDANCE_RECORDS_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      [
        'Manager',
        ['attendance.view', 'attendance.create', 'attendance.update', 'attendance.resolve'],
      ],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (34001 …), clear of module 330', () => {
    expect(ATTENDANCE_RECORDS_GRANT_ROW).toBe(34001);
    expect(ATTENDANCE_RECORDS_GRANT_ROW).toBeGreaterThan(
      ATTENDANCE_GRANT_ROW + ATTENDANCE_GRANTS[0].codes.length,
    );
  });

  it('writes one link per code, each once, with a row id of its own', async () => {
    const ids = [];
    const db = {
      query: async (sql, values) => {
        expect(sql).toContain('INSERT INTO role_permissions');
        ids.push(values[0]);
      },
    };
    await seedAttendanceRecordsGrants(db, { companyId: 'company' });
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
  });
});

// add-audit-log-screen task 1.1 — module 350: `audit.view` on the Manager role (Part 8 §14 · D-AUD-01 · D-ROLE-09);
// dev-seed.int.test.ts runs it on a database.
describe('fixture 350-audit-grants (add-audit-log-screen task 1.1)', () => {
  it('gives the Manager audit.view and the Barber nothing', () => {
    expect(AUDIT_GRANTS.map(({ role, codes }) => [role, [...codes]])).toStrictEqual([
      ['Manager', ['audit.view']],
    ]);
  });

  it('numbers its role_permissions rows in a block of its own (35001 …), clear of module 340', () => {
    expect(AUDIT_GRANT_ROW).toBe(35001);
    expect(AUDIT_GRANT_ROW).toBeGreaterThan(
      ATTENDANCE_RECORDS_GRANT_ROW + ATTENDANCE_RECORDS_GRANTS[0].codes.length,
    );
  });

  it('writes one link, once, with a row id of its own', async () => {
    const ids = [];
    const db = {
      query: async (sql, values) => {
        expect(sql).toContain('INSERT INTO role_permissions');
        ids.push(values[0]);
      },
    };
    await seedAuditGrants(db, { companyId: 'company' });
    expect(ids).toHaveLength(1);
  });
});
