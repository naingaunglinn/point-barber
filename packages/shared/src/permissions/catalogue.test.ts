// The package itself does no I/O (CG-ARCH-07); only this test reads files, so only it sees Node.
/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PERMISSIONS, type PermissionCode, permissionLevel } from './catalogue.js';
import { permissionCatalogueSchema, permissionEntrySchema } from './schema.js';

// Spec "The permission catalogue is one file and holds the 21 Part 1 codes" (D-ROLE-08 · ADR-011 ·
// ADR-012 · design D10) — add-foundation-auth-access task 1.4.
const shared = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const json: unknown = JSON.parse(
  readFileSync(join(shared, 'definitions/permissions.json'), 'utf8'),
);

/** The modules of Part 1 §10; the codes of later parts are added by their changes (Part 4 §9 below). */
const PART1_MODULES = new Set(['company', 'branch', 'employee', 'role', 'settings']);
/** The private code of module `employee` that Part 8 adds (add-employee-documents); it is not one of the 21 of Part 1. */
const EMPLOYEE_DOCUMENTS = 'employee.documents';
const isPart1 = (entry: { readonly module: string; readonly code: string }): boolean =>
  PART1_MODULES.has(entry.module) && entry.code !== EMPLOYEE_DOCUMENTS;
/**
 * The Part 2 §12 modules on main so far: `schedule` (add-schedule-patterns), `service` (add-service-catalogue)
 * and `price` (add-service-prices), below.
 */
const PART2_MODULES = new Set(['price', 'schedule', 'service', 'eligibility']);
/** Part 2 §12 — the `leave_type` module of add-leave-types (below). */
const PART2_LEAVE_TYPE_MODULES = new Set(['leave_type']);
const PART4_MODULES = new Set(['visit', 'sale', 'payment', 'discount', 'payment_method']);
/** The Part 8 §14 modules on main so far: `website` (add-website-management, below). */
const PART8_MODULES = new Set(['website', 'data']);
/**
 * The Part 3 §7 modules on main so far: `customer` (add-customer-management), `booking_cancel_reason`
 * (add-booking-cancel-reasons) and `booking` (add-staff-booking), below.
 */
const PART3_MODULES = new Set(['customer', 'booking_cancel_reason', 'booking']);
/** The `booking` module of add-staff-booking (below). */
const PART3_BOOKING_MODULES = new Set(['booking']);
/** The Part 5 §14 modules on main so far: `payroll` and `receivable` (add-receivables), below. */
const PART5_MODULES = new Set(['payroll', 'receivable']);
/** The Part 8 §14 `backup` module of add-backup-restore, below. */
const PART8_BACKUP_MODULES = new Set(['backup']);
/** The Part 8 §14 `notification` module of add-notifications-inbox, below. */
const PART8_NOTIFICATION_MODULES = new Set(['notification']);
/** The Part 5 §14 `payroll_category` module of add-salaries-pay-tab, below. */
const PART5_CATEGORY_MODULES = new Set(['payroll_category']);
/** The Part 7 §10 module on main so far: `closing` (add-daily-closing), below; the cash-out and finance codes come later. */
const PART7_CLOSING_MODULES = new Set(['closing']);
/** The Part 5 §14 module of add-commission-plans (below): `commission`. */
const PART5_COMMISSION_MODULES = new Set(['commission']);
/** The Part 6 §10 modules of add-product-catalogue (below); `stock`, `purchase` and `transfer` come later. */
const PART6_MODULES = new Set(['product', 'supplier', 'stock_adjustment_reason']);
/** The Part 5 §14 module `attendance_qr` of add-attendance-clock (below). */
const PART5_ATTENDANCE_QR_MODULES = new Set(['attendance_qr']);
/** The Part 7 §10 modules of add-expenses-incomes (below); the cash-out codes come later. */
const PART7_MODULES = new Set(['expense', 'income']);
/** The Part 7 §10 module of add-pnl (below). */
const PART7_PNL_MODULES = new Set(['pnl']);
/** The `stock` module of add-stock-levels-usage and add-stock-counts (below). */
const PART6_STOCK_MODULES = new Set(['stock']);
/** The `cashout` module of add-cash-outs-returns (below); the other Part 7 modules come with their changes. */
const PART7_CASHOUT_MODULES = new Set(['cashout']);
/** The Part 7 §10 modules of add-finance-master-lists: the cash-out reason and the finance category lists. */
const PART7_FINANCE_LIST_MODULES = new Set(['cashout_reason', 'finance_category']);
/** The nine report modules of add-reports-sales and add-reports-operations (below); report ⑥ is gated by `pnl.view`. */
const PART8_REPORT_MODULES = new Set([
  'report_sales',
  'report_barber_performance',
  'report_payments',
  'report_discounts_refunds',
  'report_closing_cash',
  'report_commission_payroll',
  'report_attendance_leave',
  'report_bookings_customers',
  'report_stock',
]);
/** The `transfer` module of add-stock-transfers (below); `purchase` comes with add-purchases. */
const PART6_TRANSFER_MODULES = new Set(['transfer']);
/** The `leave` module of add-leave-requests (below); `leave_type` is the master list of add-leave-types. */
const PART2_LEAVE_MODULES = new Set(['leave']);
/** The `attendance` module of add-attendance-records (below); `attendance_qr` is the branch QR of add-attendance-clock. */
const PART5_ATTENDANCE_MODULES = new Set(['attendance']);
/** The `purchase` module of add-purchases (below). */
const PART6_PURCHASE_MODULES = new Set(['purchase']);

const count = <K extends string>(values: readonly K[]) =>
  values.reduce<Record<string, number>>(
    (acc, value) => ({ ...acc, [value]: (acc[value] ?? 0) + 1 }),
    {},
  );

describe('add-foundation-auth-access · access · The permission catalogue is one file and holds the 21 Part 1 codes', () => {
  it('Scenario: Count by level and by kind', () => {
    const all = permissionCatalogueSchema.parse(json);
    const entries = all.filter(isPart1);
    expect(entries).toHaveLength(21);
    expect(count(entries.map((entry) => entry.level))).toStrictEqual({
      company: 8,
      branch: 11,
      mixed: 2,
    });
    expect(count(entries.map((entry) => entry.kind))).toStrictEqual({ crud: 16, special: 5 });
    expect(all.filter((entry) => entry.action === 'manage')).toStrictEqual([]);
    for (const entry of all) expect(entry.label_key).toBe(`permission.${entry.code}`);
  });

  it('Scenario: A code that is not in the file does not compile', () => {
    const known: PermissionCode = 'employee.view';
    // @ts-expect-error — 'employee.manage' is not in permissions.json; `pnpm typecheck` fails here
    // the day PermissionCode accepts any string.
    const unknown: PermissionCode = 'employee.manage';
    expect([known, unknown]).toHaveLength(2);
  });

  it('holds the codes and levels of the Part 1 table', () => {
    const part1 = PERMISSIONS.filter(isPart1);
    expect(Object.fromEntries(part1.map((entry) => [entry.code, entry.level]))).toStrictEqual({
      'company.view': 'company',
      'company.update': 'company',
      'branch.view': 'branch',
      'branch.create': 'company',
      'branch.update': 'branch',
      'branch.delete': 'company',
      'employee.view': 'branch',
      'employee.create': 'branch',
      'employee.update': 'branch',
      'employee.delete': 'branch',
      'employee.rating_update': 'branch',
      'employee.earnings_update': 'branch',
      'employee.access_update': 'branch',
      'employee.branch_assign': 'branch',
      'role.view': 'company',
      'role.create': 'company',
      'role.update': 'company',
      'role.delete': 'company',
      'role.assign': 'branch',
      'settings.view': 'mixed',
      'settings.update': 'mixed',
    });
  });

  it('marks the five special actions', () => {
    expect(
      PERMISSIONS.filter((entry) => isPart1(entry) && entry.kind === 'special').map(
        (entry) => entry.code,
      ),
    ).toStrictEqual([
      'employee.rating_update',
      'employee.earnings_update',
      'employee.access_update',
      'employee.branch_assign',
      'role.assign',
    ]);
  });

  it('holds nothing but the codes of Parts 1, 2, 3, 4, 5, 6, 7 and 8', () => {
    const modules = new Set([
      ...PART1_MODULES,
      ...PART2_MODULES,
      ...PART2_LEAVE_TYPE_MODULES,
      ...PART2_LEAVE_MODULES,
      ...PART3_MODULES,
      ...PART4_MODULES,
      ...PART5_ATTENDANCE_QR_MODULES,
      ...PART5_ATTENDANCE_MODULES,
      ...PART5_MODULES,
      ...PART5_CATEGORY_MODULES,
      ...PART5_COMMISSION_MODULES,
      ...PART6_MODULES,
      ...PART7_MODULES,
      ...PART7_PNL_MODULES,
      ...PART7_CLOSING_MODULES,
      ...PART6_STOCK_MODULES,
      ...PART7_CASHOUT_MODULES,
      ...PART7_FINANCE_LIST_MODULES,
      ...PART8_REPORT_MODULES,
      ...PART6_TRANSFER_MODULES,
      ...PART6_PURCHASE_MODULES,
      ...PART8_MODULES,
      ...PART8_BACKUP_MODULES,
      ...PART8_NOTIFICATION_MODULES,
    ]);
    expect(PERMISSIONS.filter((entry) => !modules.has(entry.module))).toStrictEqual([]);
  });

  it('answers the level of a code', () => {
    expect(permissionLevel('settings.update')).toBe('mixed');
    expect(permissionLevel('role.assign')).toBe('branch');
  });

  it('typed copy equals the JSON file (permissions:generate --check)', () => {
    const result = spawnSync(
      process.execPath,
      [join(shared, 'scripts/generate-permissions.mjs'), '--check'],
      { encoding: 'utf8' },
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(PERMISSIONS).toStrictEqual(json);
  });
});

// add-walkin-visit-checkout task 1.3 — the 22 codes of Part 4 §9 with their kind and level (ADR-011 ·
// ADR-012).
describe('add-walkin-visit-checkout · the 22 Part 4 codes', () => {
  it('holds the codes, kinds and levels of the Part 4 table', () => {
    const part4 = PERMISSIONS.filter((entry) => PART4_MODULES.has(entry.module));
    expect(
      Object.fromEntries(part4.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`])),
    ).toStrictEqual({
      'visit.view': 'crud · branch',
      'visit.update': 'crud · branch',
      'visit.delete': 'crud · branch',
      'sale.view': 'crud · branch',
      'sale.create': 'crud · branch',
      'sale.delete': 'crud · branch',
      'sale.finish_override': 'special · branch',
      'sale.override_price': 'special · branch',
      'sale.late_entry': 'special · branch',
      'sale.refund': 'special · branch',
      'sale.adjust': 'special · branch',
      'payment.view': 'crud · branch',
      'payment.verify': 'special · branch',
      'discount.view': 'crud · mixed',
      'discount.create': 'crud · company',
      'discount.update': 'crud · company',
      'discount.delete': 'crud · company',
      'discount.approve': 'special · branch',
      'payment_method.view': 'crud · company',
      'payment_method.create': 'crud · company',
      'payment_method.update': 'crud · company',
      'payment_method.delete': 'crud · company',
    });
  });

  it('types a Part 4 code', () => {
    const code: PermissionCode = 'sale.finish_override';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-booking-cancel-reasons task 1.2 — spec "Four cancel-reason permission codes exist at company level"
// (Part 3 §7 · ADR-011 · ADR-012 · D-ROLE-09). The sync that gives them to the company-admin role, and
// the Manager and Barber seed roles without them: base-seed.int.test.ts.
describe('add-booking-cancel-reasons · booking · Four cancel-reason permission codes exist at company level', () => {
  it('holds the four codes of the Part 3 table, each crud · company with its label key', () => {
    const reasons = PERMISSIONS.filter((entry) => entry.module === 'booking_cancel_reason');
    expect(
      reasons.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['booking_cancel_reason.view', 'crud · company', 'permission.booking_cancel_reason.view'],
      ['booking_cancel_reason.create', 'crud · company', 'permission.booking_cancel_reason.create'],
      ['booking_cancel_reason.update', 'crud · company', 'permission.booking_cancel_reason.update'],
      ['booking_cancel_reason.delete', 'crud · company', 'permission.booking_cancel_reason.delete'],
    ]);
  });

  it('types a cancel-reason code', () => {
    const code: PermissionCode = 'booking_cancel_reason.update';
    expect(permissionLevel(code)).toBe('company');
  });
});

// add-schedule-patterns task 1.2 and add-schedule-roster task 1.1 — specs "Two schedule codes exist" and
// "Two more schedule codes exist" (Part 2 §12 · ADR-011 · ADR-012): `schedule.view`, `schedule.update` and
// `schedule.create`, `schedule.delete`, kind crud, level branch.
describe('add-schedule-patterns · scheduling · The schedule codes exist', () => {
  it('holds the four codes with their kind, level and label key', () => {
    const schedule = PERMISSIONS.filter((entry) => entry.module === 'schedule');
    expect(
      schedule.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['schedule.view', 'crud · branch', 'permission.schedule.view'],
      ['schedule.create', 'crud · branch', 'permission.schedule.create'],
      ['schedule.update', 'crud · branch', 'permission.schedule.update'],
      ['schedule.delete', 'crud · branch', 'permission.schedule.delete'],
    ]);
  });

  it('types a schedule code', () => {
    const code: PermissionCode = 'schedule.update';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-attendance-clock task 1.2 — spec "The branch QR module has three permission codes" (Part 5 §14 ·
// ADR-011 · ADR-012 · D-ROLE-09): kind crud, level branch; the Admin holds all three, the Manager
// view and create (seed-roles.test.ts), the Barber none.
describe('add-attendance-clock · attendance · The branch QR module has three permission codes', () => {
  it('holds the three codes with their kind, level and label key', () => {
    const qr = PERMISSIONS.filter((entry) => PART5_ATTENDANCE_QR_MODULES.has(entry.module));
    expect(
      qr.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['attendance_qr.view', 'crud · branch', 'permission.attendance_qr.view'],
      ['attendance_qr.create', 'crud · branch', 'permission.attendance_qr.create'],
      ['attendance_qr.delete', 'crud · branch', 'permission.attendance_qr.delete'],
    ]);
  });

  it('types a branch QR code', () => {
    const code: PermissionCode = 'attendance_qr.delete';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-leave-types task 1.2 — spec "The leave-type module has four permission codes" (Part 2 §12 ·
// ADR-011 · ADR-012 · D-ROLE-08 · design D3): kind crud, level company — a company master. The sync
// that gives them to a company-admin role, and not to the seed Manager or Barber: base-seed.int.test.ts.
describe('add-leave-types · leave · The leave-type module has four permission codes', () => {
  it('holds the four codes with their kind, level and label key', () => {
    const leaveType = PERMISSIONS.filter((entry) => PART2_LEAVE_TYPE_MODULES.has(entry.module));
    expect(
      leaveType.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['leave_type.view', 'crud · company', 'permission.leave_type.view'],
      ['leave_type.create', 'crud · company', 'permission.leave_type.create'],
      ['leave_type.update', 'crud · company', 'permission.leave_type.update'],
      ['leave_type.delete', 'crud · company', 'permission.leave_type.delete'],
    ]);
  });

  it('types a leave-type code', () => {
    const code: PermissionCode = 'leave_type.delete';
    expect(permissionLevel(code)).toBe('company');
  });
});

// add-service-catalogue task 1.2 — the four `service.*` codes of Part 2 §12 with their kind and level
// (ADR-011 · ADR-012 · API-PERM-06 #5); the sync that gives them to a company-admin role is in
// base-seed.int.test.ts.
describe('add-service-catalogue · the four Part 2 service codes', () => {
  it('holds the codes, kinds and levels of the Part 2 table', () => {
    const service = PERMISSIONS.filter((entry) => entry.module === 'service');
    expect(
      Object.fromEntries(service.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`])),
    ).toStrictEqual({
      'service.view': 'crud · mixed',
      'service.create': 'crud · company',
      'service.update': 'crud · mixed',
      'service.delete': 'crud · company',
    });
  });

  it('types a Part 2 code', () => {
    const code: PermissionCode = 'service.update';
    expect(permissionLevel(code)).toBe('mixed');
  });
});

// add-service-prices task 1.1 — the three `price.*` codes of Part 2 §12 with their kind and level
// (ADR-011 · ADR-012 · D-ROLE-08); the sync that gives them to a company-admin role is in
// base-seed.int.test.ts.
describe('add-service-prices · the three Part 2 price codes', () => {
  it('holds the codes, kinds, levels and label keys of the Part 2 table — every one branch level', () => {
    const price = PERMISSIONS.filter((entry) => entry.module === 'price');
    expect(
      price.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['price.view', 'crud · branch', 'permission.price.view'],
      ['price.update', 'crud · branch', 'permission.price.update'],
      ['price.delete', 'crud · branch', 'permission.price.delete'],
    ]);
  });

  it('types a price code', () => {
    const code: PermissionCode = 'price.update';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-customer-management task 1.2 — customers "The four `customer.*` codes are shared-level codes
// with their seed" (Part 3 §7 · ADR-011 · ADR-012 · D-ROLE-08).
describe('add-customer-management · the four Part 3 customer codes', () => {
  it('holds the codes, kinds and levels of the Part 3 table — every one shared', () => {
    const part3 = PERMISSIONS.filter((entry) => entry.module === 'customer');
    expect(
      Object.fromEntries(part3.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`])),
    ).toStrictEqual({
      'customer.view': 'crud · shared',
      'customer.create': 'crud · shared',
      'customer.update': 'crud · shared',
      'customer.delete': 'crud · shared',
    });
    for (const entry of part3) expect(entry.label_key).toBe(`permission.${entry.code}`);
  });

  it('types a Part 3 code', () => {
    const code: PermissionCode = 'customer.update';
    expect(permissionLevel(code)).toBe('shared');
  });
});

// add-website-management task 1.2 — spec "Website has two permission codes with the mixed level"
// (Part 8 §14 · P8-RULE-01 · ADR-011 · ADR-012 — owner F7: one `website.update`, no branch twin).
describe('add-website-management · website · Website has two permission codes with the mixed level', () => {
  it('holds the two codes of this change with their kind, level and label key', () => {
    const website = PERMISSIONS.filter((entry) => entry.module === 'website');
    expect(
      website.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['website.view', 'crud · mixed', 'permission.website.view'],
      ['website.update', 'crud · mixed', 'permission.website.update'],
    ]);
  });

  it('types a website code', () => {
    const code: PermissionCode = 'website.update';
    expect(permissionLevel(code)).toBe('mixed');
  });
});

// add-data-export task 1.2 — spec "The code `data.export` is a special, mixed code held by Admin only"
// (Part 8 §16 · P8-RULE-01 · D-ROLE-09). The seed matrix: base-seed.int.test.ts.
describe('add-data-export · data-management · The code data.export is special and mixed', () => {
  it('holds one code of the module data, special, mixed, with its label key', () => {
    const data = PERMISSIONS.filter((entry) => entry.module === 'data');
    expect(
      data.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([['data.export', 'special · mixed', 'permission.data.export']]);
  });

  it('types the code and answers its level', () => {
    const code: PermissionCode = 'data.export';
    expect(permissionLevel(code)).toBe('mixed');
  });
});

// add-service-eligibility task 1.1 — spec "Two eligibility codes exist and the Manager seed holds both"
// (Part 2 §12 · ADR-011 · ADR-012): kind `crud`, level `branch`, the label key `permission.<code>`.
describe('add-service-eligibility · services-pricing · Two eligibility codes exist and the Manager seed holds both', () => {
  it('Scenario: The catalogue', () => {
    const eligibility = PERMISSIONS.filter((entry) => entry.module === 'eligibility');
    expect(
      eligibility.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['eligibility.view', 'crud · branch', 'permission.eligibility.view'],
      ['eligibility.update', 'crud · branch', 'permission.eligibility.update'],
    ]);
  });

  it('types an eligibility code', () => {
    const code: PermissionCode = 'eligibility.update';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-product-catalogue task 1.2 — spec "The product catalogue has twelve permission codes" (Part 6 §10 ·
// ADR-011 · ADR-012 · API-PERM-06 · D-ROLE-09): kind crud, level company, label key `permission.<code>`.
// The sync that gives them to a company-admin role, and the Manager and Barber seeds: base-seed.int.test.ts.
describe('add-product-catalogue · inventory · The product catalogue has twelve permission codes', () => {
  const ACTIONS = ['view', 'create', 'update', 'delete'];
  const MODULES = ['product', 'supplier', 'stock_adjustment_reason'];

  it('holds the twelve codes of the Part 6 table, each crud · company with its label key', () => {
    const part6 = PERMISSIONS.filter((entry) => PART6_MODULES.has(entry.module));
    expect(
      part6.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual(
      MODULES.flatMap((module) =>
        ACTIONS.map((action) => [
          `${module}.${action}`,
          'crud · company',
          `permission.${module}.${action}`,
        ]),
      ),
    );
  });

  it('types a Part 6 code', () => {
    const code: PermissionCode = 'stock_adjustment_reason.delete';
    expect(permissionLevel(code)).toBe('company');
  });
});

// add-pnl task 1.2 — spec "The code pnl.view exists at mixed level and the Manager holds it" (Part 7 §10 · D-FIN-05 ·
// D-ROLE-09 · ADR-011 · ADR-012): exactly one entry, module `pnl`, action `view`, kind `crud`, level `mixed`. The
// sync, the Manager and the Barber seeds: base-seed.int.test.ts.
describe('add-pnl · finance-closing · The code pnl.view exists at mixed level', () => {
  it('holds exactly one pnl entry: pnl.view, crud, mixed, with its label key', () => {
    const pnl = PERMISSIONS.filter((entry) => PART7_PNL_MODULES.has(entry.module));
    expect(
      pnl.map((entry) => [
        entry.code,
        entry.module,
        entry.action,
        entry.kind,
        entry.level,
        entry.label_key,
      ]),
    ).toStrictEqual([['pnl.view', 'pnl', 'view', 'crud', 'mixed', 'permission.pnl.view']]);
    expect(PERMISSIONS.filter((entry) => entry.code === 'pnl.view')).toHaveLength(1);
  });

  it('types the code', () => {
    const code: PermissionCode = 'pnl.view';
    expect(permissionLevel(code)).toBe('mixed');
  });
});

// add-expenses-incomes task 1.2 — spec "Ten expense and income permission codes exist at mixed level"
// (Part 7 §10 · ADR-011 · ADR-012 · D-ROLE-09): level mixed, kind crud, special for the two approve
// codes. The sync, the Manager and the Barber seeds: base-seed.int.test.ts.
describe('add-expenses-incomes · finance-closing · Ten expense and income permission codes', () => {
  it('holds the ten codes, each mixed, approve special, with its label key', () => {
    const part7 = PERMISSIONS.filter((entry) => PART7_MODULES.has(entry.module));
    expect(
      part7.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual(
      ['expense', 'income'].flatMap((module) =>
        ['view', 'create', 'update', 'delete', 'approve'].map((action) => [
          `${module}.${action}`,
          `${action === 'approve' ? 'special' : 'crud'} · mixed`,
          `permission.${module}.${action}`,
        ]),
      ),
    );
  });

  it('types a Part 7 code', () => {
    const code: PermissionCode = 'income.approve';
    expect(permissionLevel(code)).toBe('mixed');
  });
});

// add-stock-levels-usage task 1.3 — spec "Stock has four permission codes of this change" (Part 6 §10 · ADR-011 ·
// ADR-012 · API-PERM-06 · D-STK-04): `stock.view` and `stock.update` are crud, `stock.usage` and `stock.adjust`
// special, all at branch level, each with its label key. The seed roles: base-seed.int.test.ts.
describe('add-stock-levels-usage · inventory · Stock has four permission codes of this change', () => {
  it('holds the stock codes, each branch level with its label key', () => {
    const stock = PERMISSIONS.filter((entry) => PART6_STOCK_MODULES.has(entry.module));
    expect(
      stock.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['stock.view', 'crud · branch', 'permission.stock.view'],
      ['stock.update', 'crud · branch', 'permission.stock.update'],
      ['stock.usage', 'special · branch', 'permission.stock.usage'],
      ['stock.adjust', 'special · branch', 'permission.stock.adjust'],
      ['stock.count', 'special · branch', 'permission.stock.count'],
    ]);
  });

  it('types a stock code', () => {
    const code: PermissionCode = 'stock.usage';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-stock-counts task 1.2 — spec "Stock counts have one permission code" (Part 6 §10 · ADR-011 · ADR-012 ·
// API-PERM-06 · D-ROLE-09 · owner D9): `stock.count` is special, branch level, with its label key. The seed
// roles: base-seed.int.test.ts and me.int.test.ts.
describe('add-stock-counts · inventory · Stock counts have one permission code', () => {
  it('holds stock.count as a special branch code with its label key', () => {
    const entries = PERMISSIONS.filter((entry) => entry.code === 'stock.count');
    expect(
      entries.map((entry) => [
        entry.module,
        entry.action,
        entry.kind,
        entry.level,
        entry.label_key,
      ]),
    ).toStrictEqual([['stock', 'count', 'special', 'branch', 'permission.stock.count']]);
  });

  it('types the code', () => {
    const code: PermissionCode = 'stock.count';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-reports-sales task 1.2 — spec "Reports ① – ⑤ have one view code each" (Part 8 §14 · D-RPT-01): five crud codes
// at branch level, module `report_<key>`, and no code for report ⑥. The seed roles: base-seed.int.test.ts.
describe('add-reports-sales · reports-dashboards · Reports ① – ⑤ have one view code each', () => {
  it('holds the nine codes, each branch level with its label key — ⑦ is private', () => {
    const reports = PERMISSIONS.filter((entry) => PART8_REPORT_MODULES.has(entry.module));
    expect(
      reports.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual(
      [
        'report_sales',
        'report_barber_performance',
        'report_payments',
        'report_discounts_refunds',
        'report_closing_cash',
        'report_commission_payroll',
        'report_attendance_leave',
        'report_bookings_customers',
        'report_stock',
      ].map((module) => [
        `${module}.view`,
        module === 'report_commission_payroll' ? 'crud · private' : 'crud · branch',
        `permission.${module}.view`,
      ]),
    );
  });

  it('Scenario: No code for report ⑥ is added', () => {
    expect(PERMISSIONS.filter((entry) => entry.code.startsWith('report_expenses'))).toStrictEqual(
      [],
    );
  });

  it('types a report code', () => {
    const code: PermissionCode = 'report_sales.view';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-stock-transfers task 1.2 — spec "Transfers have six permission codes" (Part 6 §10 · ADR-011 · ADR-012 ·
// API-PERM-06 · D-ROLE-09): four crud and two special codes, all at branch level, each with its label key. The
// seed roles: base-seed.int.test.ts.
describe('add-stock-transfers · inventory · Transfers have six permission codes', () => {
  it('holds the six codes, each branch level with its label key', () => {
    const transfers = PERMISSIONS.filter((entry) => PART6_TRANSFER_MODULES.has(entry.module));
    expect(
      transfers.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['transfer.view', 'crud · branch', 'permission.transfer.view'],
      ['transfer.create', 'crud · branch', 'permission.transfer.create'],
      ['transfer.update', 'crud · branch', 'permission.transfer.update'],
      ['transfer.delete', 'crud · branch', 'permission.transfer.delete'],
      ['transfer.send', 'special · branch', 'permission.transfer.send'],
      ['transfer.receive', 'special · branch', 'permission.transfer.receive'],
    ]);
  });

  it('types a transfer code', () => {
    const code: PermissionCode = 'transfer.receive';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-purchases task 1.2 — spec "Purchases have five permission codes" (Part 6 §10 · ADR-011 · ADR-012 ·
// API-PERM-06 · D-ROLE-09): four `crud` codes and `purchase.post` special, each at level `branch`, each with its
// label key. The sync that gives them to the company-admin role: base-seed.int.test.ts.
describe('add-purchases · inventory · Purchases have five permission codes', () => {
  it('holds the five purchase codes exactly once, branch level, with their label keys', () => {
    const rows = PERMISSIONS.filter((entry) => PART6_PURCHASE_MODULES.has(entry.module));
    expect(
      rows.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['purchase.view', 'crud · branch', 'permission.purchase.view'],
      ['purchase.create', 'crud · branch', 'permission.purchase.create'],
      ['purchase.update', 'crud · branch', 'permission.purchase.update'],
      ['purchase.delete', 'crud · branch', 'permission.purchase.delete'],
      ['purchase.post', 'special · branch', 'permission.purchase.post'],
    ]);
  });

  it('types the codes and answers their level', () => {
    const code: PermissionCode = 'purchase.post';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-staff-booking task 1.2 — spec "Four booking permission codes exist and the seed roles hold them" (Part 3 §7 ·
// ADR-011 · ADR-012 · D-ROLE-09 · owner #9): four `crud` codes at level `branch`, each with its label key. The sync
// that gives them to the company-admin role, and the Manager and Barber seed sets: base-seed.int.test.ts.
describe('add-staff-booking · booking · Four booking permission codes exist', () => {
  it('holds the four booking codes exactly once, branch level, with their label keys', () => {
    const rows = PERMISSIONS.filter((entry) => PART3_BOOKING_MODULES.has(entry.module));
    expect(
      rows.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['booking.view', 'crud · branch', 'permission.booking.view'],
      ['booking.create', 'crud · branch', 'permission.booking.create'],
      ['booking.update', 'crud · branch', 'permission.booking.update'],
      ['booking.delete', 'crud · branch', 'permission.booking.delete'],
    ]);
  });

  it('types the codes and answers their level', () => {
    const code: PermissionCode = 'booking.create';
    expect(permissionLevel(code)).toBe('branch');
    expect(permissionLevel('booking.view')).toBe('branch');
  });
});

// add-leave-requests task 1.2 — spec "The leave module has five permission codes" (Part 2 §12 · ADR-011 ·
// ADR-012 · API-PERM-06 · D-ROLE-09): four crud codes and the special `leave.approve`, all at branch level, each
// with its label key. The seed roles: base-seed.int.test.ts.
describe('add-leave-requests · leave · The leave module has five permission codes', () => {
  it('holds the five codes, each branch level with its label key', () => {
    const leave = PERMISSIONS.filter((entry) => PART2_LEAVE_MODULES.has(entry.module));
    expect(
      leave.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['leave.view', 'crud · branch', 'permission.leave.view'],
      ['leave.create', 'crud · branch', 'permission.leave.create'],
      ['leave.update', 'crud · branch', 'permission.leave.update'],
      ['leave.delete', 'crud · branch', 'permission.leave.delete'],
      ['leave.approve', 'special · branch', 'permission.leave.approve'],
    ]);
  });

  it('types a leave code', () => {
    const code: PermissionCode = 'leave.approve';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-attendance-records task 1.2 — spec "The attendance module has four permission codes" (Part 5 §14 ·
// ADR-011 · ADR-012 · API-PERM-06 · D-ROLE-09): three crud codes and the special `attendance.resolve`, all at
// branch level, each with its label key. The seed roles: base-seed.int.test.ts.
describe('add-attendance-records · attendance · The attendance module has four permission codes', () => {
  it('holds the four codes, each branch level with its label key', () => {
    const attendance = PERMISSIONS.filter((entry) => PART5_ATTENDANCE_MODULES.has(entry.module));
    expect(
      attendance.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['attendance.view', 'crud · branch', 'permission.attendance.view'],
      ['attendance.create', 'crud · branch', 'permission.attendance.create'],
      ['attendance.update', 'crud · branch', 'permission.attendance.update'],
      ['attendance.resolve', 'special · branch', 'permission.attendance.resolve'],
    ]);
  });

  it('types an attendance code', () => {
    const code: PermissionCode = 'attendance.resolve';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-employee-documents task 1.2 — spec "`employee.documents` is a private special code …" (API Part 8 §14 ·
// ADR-012 · D-EMP-03): the ninth code of module `employee`, special, private, with its label key; the Admin seed
// reaches it through `sync.code_tables` (apps/api/test/employee-documents-code.int.test.ts).
describe('add-employee-documents · organization · employee.documents is a private special code', () => {
  it('is the ninth code of module employee, special and private, with its label key', () => {
    const employee = PERMISSIONS.filter((entry) => entry.module === 'employee');
    expect(employee).toHaveLength(9);
    expect(
      employee
        .filter((entry) => entry.code === EMPLOYEE_DOCUMENTS)
        .map((entry) => [entry.module, entry.action, entry.kind, entry.level, entry.label_key]),
    ).toStrictEqual([
      ['employee', 'documents', 'special', 'private', 'permission.employee.documents'],
    ]);
  });

  it('types the code and answers its level', () => {
    const code: PermissionCode = 'employee.documents';
    expect(permissionLevel(code)).toBe('private');
  });

  it('is the only private code of module employee', () => {
    expect(
      PERMISSIONS.filter((entry) => entry.module === 'employee' && entry.level === 'private').map(
        (entry) => entry.code,
      ),
    ).toStrictEqual([EMPLOYEE_DOCUMENTS]);
  });
});

describe('permissionEntrySchema', () => {
  const entry = {
    code: 'branch.view',
    module: 'branch',
    action: 'view',
    kind: 'crud',
    level: 'branch',
    label_key: 'permission.branch.view',
    description: 'branch · view',
  };

  it('accepts a well-formed entry', () => {
    expect(permissionEntrySchema.parse(entry)).toStrictEqual(entry);
  });

  it.each([
    [
      'a manage action',
      { code: 'branch.manage', action: 'manage', label_key: 'permission.branch.manage' },
    ],
    ['a code that is not module.action', { code: 'branch.read' }],
    ['another label key', { label_key: 'branch.view' }],
    ['an unknown level', { level: 'global' }],
    ['an unknown kind', { kind: 'field' }],
    ['an extra member', { scope: 'company' }],
  ])('refuses %s', (_, change) => {
    expect(permissionEntrySchema.safeParse({ ...entry, ...change }).success).toBe(false);
  });

  it('refuses a code declared twice', () => {
    expect(permissionCatalogueSchema.safeParse([entry, entry]).success).toBe(false);
  });
});

// add-receivables task 1.2 — spec "The catalogue gains `receivable.issue`, held by the Admin only"
// (Part 5 §14 · ADR-011 · ADR-012 A1-1 · API-PERM-06): `receivable.issue` special · private, and
// `payroll.view` / `payroll.update` crud · private (the first merge creates them). The sync that gives
// them to the company-admin role, and the Manager and Barber without them: base-seed.int.test.ts.
describe('add-receivables · payroll · The catalogue gains receivable.issue, held by the Admin only', () => {
  it('holds each Part 5 code exactly once, private, with its label key', () => {
    const part5 = PERMISSIONS.filter((entry) => PART5_MODULES.has(entry.module));
    expect(
      part5.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['payroll.view', 'crud · private', 'permission.payroll.view'],
      ['payroll.update', 'crud · private', 'permission.payroll.update'],
      // add-payroll-runs task 1.2 — `payroll.create` and `payroll.delete`; never `payroll.finalize` / `payroll.pay`.
      ['payroll.create', 'crud · private', 'permission.payroll.create'],
      ['payroll.delete', 'crud · private', 'permission.payroll.delete'],
      ['receivable.issue', 'special · private', 'permission.receivable.issue'],
    ]);
    const codes = PERMISSIONS.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('types the codes and answers their level', () => {
    const issue: PermissionCode = 'receivable.issue';
    expect(permissionLevel(issue)).toBe('private');
    expect(permissionLevel('payroll.view')).toBe('private');
  });
});

// add-salaries-pay-tab task 1.2 — spec "The catalogue gains six private codes held by the Admin only"
// (API Part 5 §14 · ADR-011 · ADR-012 A1-1 · API-PERM-06): `payroll.view` / `payroll.update` came with
// add-receivables; this change adds the four `payroll_category` codes, crud · private. The sync that gives
// them to the company-admin role (and the Manager and Barber none): base-seed.int.test.ts.
describe('add-salaries-pay-tab · payroll · The catalogue gains six private codes held by the Admin only', () => {
  it('holds the six codes once each, crud and private, with their label keys', () => {
    const codes = PERMISSIONS.filter(
      (entry) => entry.module === 'payroll' || PART5_CATEGORY_MODULES.has(entry.module),
    );
    expect(
      codes.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['payroll.view', 'crud · private', 'permission.payroll.view'],
      ['payroll.update', 'crud · private', 'permission.payroll.update'],
      // add-payroll-runs A1 adds the two run codes after the salary ones.
      ['payroll.create', 'crud · private', 'permission.payroll.create'],
      ['payroll.delete', 'crud · private', 'permission.payroll.delete'],
      ['payroll_category.view', 'crud · private', 'permission.payroll_category.view'],
      ['payroll_category.create', 'crud · private', 'permission.payroll_category.create'],
      ['payroll_category.update', 'crud · private', 'permission.payroll_category.update'],
      ['payroll_category.delete', 'crud · private', 'permission.payroll_category.delete'],
    ]);
    const all = PERMISSIONS.map((entry) => entry.code);
    expect(new Set(all).size).toBe(all.length);
  });

  it('adds no code of finalize and pay (add-payroll-finalize-pay) at this change base', () => {
    const codes: string[] = PERMISSIONS.map((entry) => entry.code);
    for (const absent of ['payroll.finalize', 'payroll.pay']) {
      expect(codes).not.toContain(absent);
    }
  });

  it('types the codes and answers their level', () => {
    const code: PermissionCode = 'payroll_category.delete';
    expect(permissionLevel(code)).toBe('private');
  });
});

// add-daily-closing task 1.2 — spec "Three closing permission codes at branch level" (Part 7 §10 ·
// ADR-011 · ADR-012 · D-FIN-06 · D-ROLE-09): `closing.view` crud, `closing.close` and `closing.reopen`
// special, each branch level, one label key each. The sync that gives them to the company-admin role
// and the Manager without `closing.reopen`: base-seed.int.test.ts.
describe('add-daily-closing · finance-closing · Three closing permission codes at branch level', () => {
  it('holds each closing code exactly once, branch level, with its label key', () => {
    const closing = PERMISSIONS.filter((entry) => PART7_CLOSING_MODULES.has(entry.module));
    expect(
      closing.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['closing.view', 'crud · branch', 'permission.closing.view'],
      ['closing.close', 'special · branch', 'permission.closing.close'],
      ['closing.reopen', 'special · branch', 'permission.closing.reopen'],
    ]);
    const codes = PERMISSIONS.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('types the codes and answers their level', () => {
    const reopen: PermissionCode = 'closing.reopen';
    expect(permissionLevel(reopen)).toBe('branch');
    expect(permissionLevel('closing.view')).toBe('branch');
    expect(permissionLevel('closing.close')).toBe('branch');
  });
});

// add-commission-plans task 1.2 — spec "Five private permission codes, seeded to the Admin role only"
// (Part 5 §14 · D-ROLE-08 · AD-PERM-07): four `crud` codes and `commission.assign` special, all private,
// each with its label key. The sync that gives them to the company-admin role, and the Manager and Barber
// without them: base-seed.int.test.ts. The catalogue total depends on what else has merged, so only this
// module's rows are counted.
describe('add-commission-plans · commission · Five private permission codes', () => {
  it('holds the five commission codes exactly once, private, with their label keys', () => {
    const rows = PERMISSIONS.filter((entry) => PART5_COMMISSION_MODULES.has(entry.module));
    expect(
      rows.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['commission.view', 'crud · private', 'permission.commission.view'],
      ['commission.create', 'crud · private', 'permission.commission.create'],
      ['commission.update', 'crud · private', 'permission.commission.update'],
      ['commission.delete', 'crud · private', 'permission.commission.delete'],
      ['commission.assign', 'special · private', 'permission.commission.assign'],
    ]);
    const codes = PERMISSIONS.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('types the codes and answers their level', () => {
    const assign: PermissionCode = 'commission.assign';
    expect(permissionLevel(assign)).toBe('private');
    expect(permissionLevel('commission.view')).toBe('private');
  });
});

// add-reports-operations task 1.2 — spec "Reports ⑦ – ⑩ have one view code each" (Part 8 §14 · P5-RULE-01 · owner F1),
// Scenario: The private code is private.
describe('add-reports-operations · reports-dashboards · Reports ⑦ – ⑩ have one view code each', () => {
  it('Scenario: The private code is private — ⑦ private, ⑧ ⑨ ⑩ branch', () => {
    const level = (code: string) => PERMISSIONS.find((entry) => entry.code === code)?.level;
    expect(level('report_commission_payroll.view')).toBe('private');
    expect(level('report_attendance_leave.view')).toBe('branch');
    expect(level('report_bookings_customers.view')).toBe('branch');
    expect(level('report_stock.view')).toBe('branch');
  });

  it('types the four codes', () => {
    const code: PermissionCode = 'report_commission_payroll.view';
    expect(permissionLevel(code)).toBe('private');
    const stock: PermissionCode = 'report_stock.view';
    expect(permissionLevel(stock)).toBe('branch');
  });
});

// add-payroll-runs task 1.2 — spec "The catalogue gains `payroll.create` and `payroll.delete`, held by the
// Admin only" (API Part 5 §14 · ADR-012 A1): both crud · private with their label key; finalize and pay belong
// to add-payroll-finalize-pay. The sync and the Manager / Barber: base-seed.int.test.ts.
describe('add-payroll-runs · payroll · The catalogue gains payroll.create and payroll.delete', () => {
  it('holds both once, private, and no payroll.finalize or payroll.pay', () => {
    const codes = PERMISSIONS.filter((entry) => entry.module === 'payroll').map(
      (entry) => entry.code,
    );
    expect(
      codes.filter((code) => code === 'payroll.create' || code === 'payroll.delete'),
    ).toHaveLength(2);
    expect(permissionLevel('payroll.create')).toBe('private');
    expect(permissionLevel('payroll.delete')).toBe('private');
    expect(codes).not.toContain('payroll.finalize');
    expect(codes).not.toContain('payroll.pay');
  });
});

// add-cash-outs-returns task 1.2 — spec "Five cash-out permission codes exist at branch level" (Part 7 §10 ·
// ADR-011 · ADR-012 · D-ROLE-09): `cashout.view`, `.create`, `.update`, `.delete` are crud, `cashout.return`
// special, all branch level, each with its label key. The seed roles: base-seed.int.test.ts.
describe('add-cash-outs-returns · finance-closing · Five cash-out permission codes exist at branch level', () => {
  it('holds the five codes, each branch level with its label key', () => {
    const cashout = PERMISSIONS.filter((entry) => PART7_CASHOUT_MODULES.has(entry.module));
    expect(
      cashout.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['cashout.view', 'crud · branch', 'permission.cashout.view'],
      ['cashout.create', 'crud · branch', 'permission.cashout.create'],
      ['cashout.update', 'crud · branch', 'permission.cashout.update'],
      ['cashout.delete', 'crud · branch', 'permission.cashout.delete'],
      ['cashout.return', 'special · branch', 'permission.cashout.return'],
    ]);
  });

  it('types a cashout code', () => {
    const code: PermissionCode = 'cashout.return';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-cash-outs-returns task 1.2 — spec "Five cash-out permission codes exist at branch level" (Part 7 §10 ·
// ADR-011 · ADR-012 · D-ROLE-09): `cashout.view`, `.create`, `.update`, `.delete` are crud, `cashout.return`
// special, all branch level, each with its label key. The seed roles: base-seed.int.test.ts.
describe('add-cash-outs-returns · finance-closing · Five cash-out permission codes exist at branch level', () => {
  it('holds the five codes, each branch level with its label key', () => {
    const cashout = PERMISSIONS.filter((entry) => PART7_CASHOUT_MODULES.has(entry.module));
    expect(
      cashout.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['cashout.view', 'crud · branch', 'permission.cashout.view'],
      ['cashout.create', 'crud · branch', 'permission.cashout.create'],
      ['cashout.update', 'crud · branch', 'permission.cashout.update'],
      ['cashout.delete', 'crud · branch', 'permission.cashout.delete'],
      ['cashout.return', 'special · branch', 'permission.cashout.return'],
    ]);
  });

  it('types a cashout code', () => {
    const code: PermissionCode = 'cashout.return';
    expect(permissionLevel(code)).toBe('branch');
  });
});

// add-backup-restore task 1.3 — spec "The codes backup.view and backup.restore exist…" (API Part 8 §14 ·
// ADR-011 · ADR-012 · D-ROLE-03 · D-ROLE-08): both `special`, company level, one label key each. The sync
// that gives them to the company-admin role and not to the Manager or the Barber: base-seed.int.test.ts.
describe('add-backup-restore · data-management · The codes backup.view and backup.restore exist at company level', () => {
  it('holds the two codes once each, special and company, with their label keys', () => {
    const codes = PERMISSIONS.filter((entry) => PART8_BACKUP_MODULES.has(entry.module));
    expect(
      codes.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['backup.view', 'special · company', 'permission.backup.view'],
      ['backup.restore', 'special · company', 'permission.backup.restore'],
    ]);
  });

  it('types the codes and answers their level', () => {
    const code: PermissionCode = 'backup.restore';
    expect(permissionLevel(code)).toBe('company');
  });
});

// add-notifications-inbox task 7.2 — spec "Two permission codes open the notification types" (Part 8 §14 ·
// P1-RULE-12 · D-ROLE-09): both `crud`, company level, one label key each. The sync that gives them to the
// company-admin role and not to the Manager or the Barber: notification-types.int.test.ts.
describe('add-notifications-inbox · notification-types · The codes notification.view and notification.update exist', () => {
  it('holds the two codes once each, crud and company, with their label keys', () => {
    const codes = PERMISSIONS.filter((entry) => PART8_NOTIFICATION_MODULES.has(entry.module));
    expect(
      codes.map((entry) => [entry.code, `${entry.kind} · ${entry.level}`, entry.label_key]),
    ).toStrictEqual([
      ['notification.view', 'crud · company', 'permission.notification.view'],
      ['notification.update', 'crud · company', 'permission.notification.update'],
    ]);
  });

  it('types the codes and answers their level', () => {
    const code: PermissionCode = 'notification.update';
    expect(permissionLevel(code)).toBe('company');
  });
});
