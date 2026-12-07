import { randomUUID } from 'node:crypto';

import { AuditSource, EmployeeStatus, PERMISSIONS, ScopeType, UserStatus } from '@point/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { BaseSeed, CompanyAdmin, PermissionCatalogue } from '../src/modules/people/index.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-foundation-auth-access tasks 3.3 and 3.4 — access spec "The first start creates the seed roles
// Admin, Manager and Barber" (D-ROLE-09 · D-ORG-03) and "A company admin holds all five role codes at
// company scope and receives every new code" (P1-RULE-12 · ADR-011), on a fresh database each.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;
let runner: TransactionRunner;

beforeEach(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url });
  prisma = t.app.get(PrismaService);
  runner = t.app.get(TransactionRunner);
});
afterEach(async () => {
  await t.close();
  await db.drop();
});

const MANAGER = [
  'branch.view',
  'employee.view',
  'employee.rating_update',
  'role.assign',
  'settings.view',
  'settings.update',
  // Part 5 §14 (add-attendance-clock task 1.2).
  'attendance_qr.view',
  'attendance_qr.create',
  // Part 2 §12 (add-service-catalogue task 1.3).
  'service.view',
  'service.update',
  // Part 3 §7 (add-customer-management task 1.3).
  'customer.view',
  'customer.create',
  'customer.update',
  // Part 3 §7 (add-staff-booking task 1.3) — the four booking codes.
  'booking.view',
  'booking.create',
  'booking.update',
  'booking.delete',
  // Part 4 §9 (add-walkin-visit-checkout task 1.4).
  'visit.view',
  'visit.update',
  'visit.delete',
  'sale.view',
  'sale.create',
  'sale.delete',
  'sale.finish_override',
  'sale.override_price',
  'sale.late_entry',
  'payment.view',
  'payment.verify',
  'discount.view',
  'discount.approve',
  // Part 2 §12 (add-schedule-patterns task 1.3 · add-schedule-roster task 1.2).
  'schedule.view',
  'schedule.create',
  'schedule.update',
  'schedule.delete',
  // Part 8 §14 (add-website-management task 1.2).
  'website.view',
  'website.update',
  // Part 2 §12 (add-service-eligibility task 1.2).
  'eligibility.view',
  'eligibility.update',
  // Part 6 §10 (add-product-catalogue task 1.3).
  'product.view',
  'supplier.view',
  // Part 7 §10 (add-daily-closing task 1.2).
  'closing.view',
  'closing.close',
  // Part 2 §12 (add-service-prices task 1.2).
  'price.view',
  // Part 7 §10 (add-expenses-incomes task 1.2).
  'expense.view',
  'expense.create',
  'expense.update',
  'income.view',
  'income.create',
  'income.update',
  // Part 7 §10 (add-pnl task 1.2).
  'pnl.view',
  // Part 6 §10 (add-stock-levels-usage task 1.3).
  'stock.view',
  'stock.update',
  'stock.usage',
  'stock.adjust',
  // Part 7 §10 (add-cash-outs-returns task 1.2).
  'cashout.view',
  'cashout.create',
  'cashout.update',
  'cashout.delete',
  'cashout.return',
  // Part 6 §10 (add-stock-counts task 1.2).
  'stock.count',
  // Part 8 §14 (add-reports-sales task 1.2).
  'report_sales.view',
  'report_barber_performance.view',
  'report_payments.view',
  'report_discounts_refunds.view',
  'report_closing_cash.view',
  // Part 8 §14 (add-reports-operations task 1.2): ⑧ ⑨ ⑩ — never ⑦, which is private.
  'report_attendance_leave.view',
  'report_bookings_customers.view',
  'report_stock.view',
  // Part 6 §10 (add-stock-transfers task 1.2).
  'transfer.view',
  'transfer.create',
  'transfer.update',
  'transfer.delete',
  'transfer.send',
  'transfer.receive',
  // Part 6 §10 (add-purchases task 1.2) — the four CRUD codes, not `purchase.post` (owner D2).
  'purchase.view',
  'purchase.create',
  'purchase.update',
  'purchase.delete',
  // Part 2 §12 (add-leave-requests task 1.2).
  'leave.view',
  'leave.create',
  'leave.update',
  'leave.delete',
  'leave.approve',
  // Part 5 §14 (add-attendance-records task 1.2).
  'attendance.view',
  'attendance.create',
  'attendance.update',
  'attendance.resolve',
  // Part 8 §14 (add-audit-log-screen task 1.1).
  'audit.view',
];
// Part 3 §7 (add-customer-management task 1.3) and Part 4 §9, sorted as roleCodes() reads them.
// add-stock-levels-usage task 1.3 adds `stock.usage` (D-STK-04); add-staff-booking task 1.3 `booking.view`.
const BARBER = [
  'booking.view',
  'customer.create',
  'customer.view',
  'sale.create',
  'sale.late_entry',
  'stock.usage',
];

/** The job's two steps: the catalogue, then the base seed. */
async function firstStart(entries = PERMISSIONS) {
  await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, entries));
  await runner.run((tx) => t.app.get(BaseSeed).run(tx));
}

async function roleCodes() {
  const roles = await prisma.roles.findMany({
    select: {
      id: true,
      name_en: true,
      name_mm: true,
      status: true,
      role_permissions: { select: { permissions: { select: { code: true } } } },
    },
  });
  return Object.fromEntries(
    roles.map((role) => [
      role.name_en ?? '',
      { ...role, codes: role.role_permissions.map((link) => link.permissions.code).sort() },
    ]),
  );
}

/** An ACTIVE employee holding `roleId` at company scope, or at branch scope for `branchId`. */
async function assign(roleId: string, scope: { branchId?: string } = {}) {
  const company = await prisma.companies.findFirstOrThrow();
  const userId = randomUUID();
  const employeeId = randomUUID();
  await prisma.users.create({
    data: { id: userId, email: `${userId}@point.test`, status: UserStatus.ACTIVE },
  });
  await prisma.employees.create({
    data: {
      id: employeeId,
      company_id: company.id,
      user_id: userId,
      employee_code: userId.slice(0, 8),
      name_mm: 'x',
      status: EmployeeStatus.ACTIVE,
    },
  });
  const assignment = randomUUID();
  await prisma.employee_roles.create({
    data: {
      id: assignment,
      employee_id: employeeId,
      role_id: roleId,
      scope_type: scope.branchId === undefined ? ScopeType.COMPANY : ScopeType.BRANCHES,
      assigned_at: new Date(),
    },
  });
  if (scope.branchId !== undefined) {
    await prisma.employee_role_branches.create({
      data: { id: randomUUID(), employee_role_id: assignment, branch_id: scope.branchId },
    });
  }
  return employeeId;
}

describe('add-foundation-auth-access · access · The first start creates the seed roles Admin, Manager and Barber', () => {
  it('Scenario: Fresh database · The Manager set is the six codes', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(Object.keys(roles).sort()).toStrictEqual(['Admin', 'Barber', 'Manager']);
    expect(roles.Admin).toMatchObject({ name_mm: 'အက်ဒမင်', status: 1 });
    expect(roles.Manager).toMatchObject({ name_mm: 'မန်နေဂျာ', status: 1 });
    expect(roles.Barber).toMatchObject({ name_mm: 'ဘာဘာ', status: 1, codes: BARBER });
    expect(roles.Admin?.codes).toHaveLength(PERMISSIONS.length);
    expect(roles.Manager?.codes).toStrictEqual([...MANAGER].sort());
    expect(roles.Manager?.codes).not.toContain('employee.update');
    expect(roles.Manager?.codes).not.toContain('employee.branch_assign');
  });

  it('creates the one company row from COMPANY_NAME_MM / COMPANY_NAME_EN', async () => {
    await firstStart();
    expect(
      await prisma.companies.findMany({ select: { name_mm: true, name_en: true } }),
    ).toStrictEqual([{ name_mm: 'ပွိုင့် ဘာဘာရှော့', name_en: 'Point Barbershop' }]);
  });

  it('writes one role.create row per seed role, source 3, no actor', async () => {
    await firstStart();
    const rows = await prisma.audit_events.findMany({ where: { action: 'role.create' } });
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toMatchObject({
        source: AuditSource.SYSTEM_JOB,
        actor_user_id: null,
        branch_id: null,
        entity_type: 'roles',
      });
    }
  });

  it('a second run creates nothing', async () => {
    await firstStart();
    await firstStart();
    expect(await prisma.roles.count()).toBe(3);
    expect(await prisma.companies.count()).toBe(1);
    expect(await prisma.audit_events.count({ where: { action: 'role.create' } })).toBe(3);
  });

  it('Scenario: A changed role is left alone', async () => {
    await firstStart();
    const manager = (await roleCodes()).Manager;
    const update = await prisma.permissions.findUniqueOrThrow({
      where: { code: 'settings.update' },
    });
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.role_permissions.deleteMany({
      where: { role_id: manager?.id, permission_id: update.id },
    });
    await firstStart();
    expect((await roleCodes()).Manager?.codes).toHaveLength(MANAGER.length - 1);
    expect(await prisma.roles.count()).toBe(3);
  });
});

// add-schedule-patterns task 1.3 and add-schedule-roster task 1.2 — specs "Two schedule codes exist" and
// "Two more schedule codes exist" (Part 2 §12 · ADR-011 · ADR-012 · D-ROLE-09 · P1-RULE-12).
describe('add-schedule-roster · scheduling · Two more schedule codes exist', () => {
  it('Scenario: After the catalogue sync', async () => {
    await firstStart();
    const roles = await roleCodes();
    const schedule = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('schedule.'));
    const four = ['schedule.create', 'schedule.delete', 'schedule.update', 'schedule.view'];
    expect(schedule('Admin')).toStrictEqual(four);
    expect(schedule('Manager')).toStrictEqual(four);
    expect(schedule('Barber')).toStrictEqual([]);
  });
});

// add-service-prices tasks 1.1 / 1.2 — services-pricing "Price management needs the three price codes at the
// target branch" (Part 2 §12 · D-ROLE-08 · D-ROLE-09 · ADR-011 · ADR-012 · recorded reading 2).
describe('add-service-prices · services-pricing · Price management needs the three price codes', () => {
  const PRICE_CODES = ['price.delete', 'price.update', 'price.view'];
  const priceCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('price.'));

  it('Scenario: Seed sets — Admin all three, Manager price.view, Barber none', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(priceCodes(roles.Admin?.codes)).toStrictEqual(PRICE_CODES);
    expect(priceCodes(roles.Manager?.codes)).toStrictEqual(['price.view']);
    expect(priceCodes(roles.Barber?.codes)).toStrictEqual([]);
  });

  it('the catalogue sync gives the three codes to a company-admin role created before them', async () => {
    await firstStart();
    // hard-delete: CG-TEST-09 — rebuild the database as a deploy before the price codes left it
    await prisma.role_permissions.deleteMany({ where: { permissions: { module: 'price' } } });
    // hard-delete: CG-TEST-09 — same set-up, the codes themselves
    await prisma.permissions.deleteMany({ where: { module: 'price' } });
    expect(priceCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(priceCodes(roles.Admin?.codes)).toStrictEqual(PRICE_CODES);
    expect(priceCodes(roles.Manager?.codes)).toStrictEqual([]);
    expect(priceCodes(roles.Barber?.codes)).toStrictEqual([]);
  });
});

// add-website-management task 1.2 — spec "Website has two permission codes with the mixed level"
// (Part 8 §14 · P8-RULE-01 · ADR-011 · ADR-012 · D-ROLE-09).
describe('add-website-management · website · Website has two permission codes with the mixed level', () => {
  it('Scenario: The seed roles (the role rows of a fresh database)', async () => {
    await firstStart();
    const roles = await roleCodes();
    const website = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('website.'));
    expect(website('Admin')).toStrictEqual(['website.update', 'website.view']);
    expect(website('Manager')).toStrictEqual(['website.update', 'website.view']);
    expect(website('Barber')).toStrictEqual([]);
  });
});

// add-receivables task 1.2 — spec "The catalogue gains `receivable.issue`, held by the Admin only"
// (Part 5 §14 · D-ROLE-08 · D-ROLE-09): the sync gives the company-admin role the three Part 5 codes;
// the seed Manager and Barber hold neither `receivable.issue` nor any `payroll.*` code.
describe('add-receivables · payroll · The catalogue gains receivable.issue, held by the Admin only', () => {
  it('Scenario: Admin holds the three codes, Manager and Barber none', async () => {
    await firstStart();
    const roles = await roleCodes();
    const pay = (role: string) =>
      (roles[role]?.codes ?? []).filter(
        (code) => code.startsWith('payroll.') || code.startsWith('receivable.'),
      );
    expect(pay('Admin')).toStrictEqual([
      'payroll.create',
      'payroll.delete',
      'payroll.update',
      'payroll.view',
      'receivable.issue',
    ]);
    expect(pay('Manager')).toStrictEqual([]);
    expect(pay('Barber')).toStrictEqual([]);
  });
});

// add-salaries-pay-tab task 1.2 — spec "The catalogue gains six private codes held by the Admin only"
// (Part 5 §14 · D-ROLE-08 · D-ROLE-09): the sync gives the company-admin role the four payroll_category
// codes (payroll.view / payroll.update: add-receivables); the seed Manager and Barber hold none.
describe('add-salaries-pay-tab · payroll · The catalogue gains six private codes held by the Admin only', () => {
  it('Scenario: Admin holds the six, Manager and Barber none', async () => {
    await firstStart();
    const roles = await roleCodes();
    const pay = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('payroll'));
    // add-payroll-runs task 1.2: the sync also gives the Admin `payroll.create` and `payroll.delete`
    // (spec "held by the Admin only"), so the filter on `payroll` lists them with the six of this change.
    expect(pay('Admin')).toStrictEqual([
      'payroll.create',
      'payroll.delete',
      'payroll.update',
      'payroll.view',
      'payroll_category.create',
      'payroll_category.delete',
      'payroll_category.update',
      'payroll_category.view',
    ]);
    expect(pay('Manager')).toStrictEqual([]);
    expect(pay('Barber')).toStrictEqual([]);
  });
});

// add-backup-restore task 1.2 — spec "The codes backup.view and backup.restore exist…" (Part 8 §14 ·
// P8-RULE-01 · D-ROLE-03 · D-ROLE-08): the sync gives the company-admin role both codes; the seed Manager
// and Barber hold neither.
describe('add-backup-restore · data-management · The codes backup.view and backup.restore are held by the Admin only', () => {
  it('Scenario: Admin holds both, Manager and Barber neither', async () => {
    await firstStart();
    const roles = await roleCodes();
    const backup = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('backup.'));
    expect(backup('Admin')).toStrictEqual(['backup.restore', 'backup.view']);
    expect(backup('Manager')).toStrictEqual([]);
    expect(backup('Barber')).toStrictEqual([]);
  });
});

// add-daily-closing task 1.2 — spec "Three closing permission codes at branch level" (Part 7 §10 ·
// D-FIN-06 · D-ROLE-09): the sync gives the company-admin role the three codes; the seed Manager holds
// `closing.view` and `closing.close` and not `closing.reopen`; the seed Barber holds none.
describe('add-daily-closing · finance-closing · Three closing permission codes at branch level', () => {
  it('Scenario: The admin holds the three codes, the Manager two, the Barber none', async () => {
    await firstStart();
    const roles = await roleCodes();
    const closing = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('closing.'));
    expect(closing('Admin')).toStrictEqual(['closing.close', 'closing.reopen', 'closing.view']);
    expect(closing('Manager')).toStrictEqual(['closing.close', 'closing.view']);
    expect(closing('Barber')).toStrictEqual([]);
  });
});

// add-commission-plans task 1.2 — spec "Five private permission codes, seeded to the Admin role only"
// (Part 5 §14 · D-ROLE-08 · D-ROLE-09): the sync gives the company-admin role all five `commission.*`
// codes; the seed Manager and Barber hold none.
describe('add-commission-plans · commission · Five private permission codes, seeded to the Admin role only', () => {
  it('Scenario: Admin holds the five codes, Manager and Barber none', async () => {
    await firstStart();
    const roles = await roleCodes();
    const commission = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('commission.'));
    expect(commission('Admin')).toStrictEqual([
      'commission.assign',
      'commission.create',
      'commission.delete',
      'commission.update',
      'commission.view',
    ]);
    expect(commission('Manager')).toStrictEqual([]);
    expect(commission('Barber')).toStrictEqual([]);
  });
});

// add-service-eligibility task 1.2 — spec "Two eligibility codes exist and the Manager seed holds both"
// (Part 2 §12 · D-ROLE-09 · API-PERM-06 · ADR-011 · ADR-012): the first start gives the Manager both
// codes, the Barber neither, and the company-admin role both through the catalogue sync.
describe('add-service-eligibility · services-pricing · Two eligibility codes exist and the Manager seed holds both', () => {
  it('Scenario: The seed roles of a new company', async () => {
    await firstStart();
    const roles = await roleCodes();
    const eligibility = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('eligibility.'));
    expect(eligibility('Admin')).toStrictEqual(['eligibility.update', 'eligibility.view']);
    expect(eligibility('Manager')).toStrictEqual(['eligibility.update', 'eligibility.view']);
    expect(eligibility('Barber')).toStrictEqual([]);
  });
});

// add-leave-types task 1.2 — spec "The leave-type module has four permission codes" (Part 2 §12 ·
// ADR-011 · ADR-012 · D-ROLE-09 · P1-RULE-12 · design D3): the catalogue sync gives the four codes to
// the company-admin role; the seed Manager and Barber get none.
describe('add-leave-types · leave · The leave-type module has four permission codes', () => {
  it('Scenario: After the catalogue sync, Admin holds the four codes, Manager and Barber none', async () => {
    await firstStart();
    const roles = await roleCodes();
    const leaveType = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('leave_type.'));
    expect(leaveType('Admin')).toStrictEqual([
      'leave_type.create',
      'leave_type.delete',
      'leave_type.update',
      'leave_type.view',
    ]);
    expect(leaveType('Manager')).toStrictEqual([]);
    expect(leaveType('Barber')).toStrictEqual([]);
  });
});

// add-leave-requests task 1.2 — leave "The leave module has five permission codes" (Part 2 §12 · ADR-011 ·
// ADR-012 · API-PERM-06 · D-ROLE-09): the Admin holds all five (the catalogue sync), the Manager all five for
// its branches, the Barber none.
describe('add-leave-requests · leave · The leave module has five permission codes', () => {
  const FIVE = ['leave.approve', 'leave.create', 'leave.delete', 'leave.update', 'leave.view'];
  const leaveCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('leave.'));

  it('Scenario: The seed roles on a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(leaveCodes(roles.Admin?.codes)).toStrictEqual(FIVE);
    expect(leaveCodes(roles.Manager?.codes)).toStrictEqual(FIVE);
    expect(leaveCodes(roles.Barber?.codes)).toStrictEqual([]);
  });

  it('the catalogue sync gives the five codes to a company-admin role created before them', async () => {
    await firstStart();
    // hard-delete: CG-TEST-09 — the links of a database as a deploy before this change left it
    await prisma.role_permissions.deleteMany({ where: { permissions: { module: 'leave' } } });
    // hard-delete: CG-TEST-09 — the same database: the leave codes are not there yet
    await prisma.permissions.deleteMany({ where: { module: 'leave' } });
    expect(leaveCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(leaveCodes(roles.Admin?.codes)).toStrictEqual(FIVE);
    expect(leaveCodes(roles.Manager?.codes)).toStrictEqual([]);
  });
});

// add-attendance-records task 1.2 — attendance "The attendance module has four permission codes" (Part 5 §14 ·
// ADR-011 · ADR-012 · API-PERM-06 · D-ROLE-09): the Admin holds all four (the catalogue sync), the Manager all four
// for its branches, the Barber none.
describe('add-attendance-records · attendance · The attendance module has four permission codes', () => {
  const FOUR = ['attendance.create', 'attendance.resolve', 'attendance.update', 'attendance.view'];
  const attendanceCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('attendance.'));

  it('Scenario: The seed roles on a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(attendanceCodes(roles.Admin?.codes)).toStrictEqual(FOUR);
    expect(attendanceCodes(roles.Manager?.codes)).toStrictEqual(FOUR);
    expect(attendanceCodes(roles.Barber?.codes)).toStrictEqual([]);
  });

  it('the catalogue sync gives the four codes to a company-admin role created before them', async () => {
    await firstStart();
    // hard-delete: CG-TEST-09 — the links of a database as a deploy before this change left it
    await prisma.role_permissions.deleteMany({ where: { permissions: { code: { in: FOUR } } } });
    // hard-delete: CG-TEST-09 — the same database: the attendance codes are not there yet
    await prisma.permissions.deleteMany({ where: { code: { in: FOUR } } });
    expect(attendanceCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(attendanceCodes(roles.Admin?.codes)).toStrictEqual(FOUR);
    expect(attendanceCodes(roles.Manager?.codes)).toStrictEqual([]);
  });
});

// add-audit-log-screen task 1.1 — audit "The audit.view code opens the audit log and is seeded for admins and managers"
// (Part 8 §14 · D-AUD-01 · D-ROLE-09 · P1-RULE-12): the Admin holds it (the catalogue sync), the Manager for its
// branches, the Barber none.
describe('add-audit-log-screen · audit · The audit.view code opens the audit log', () => {
  const auditCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('audit.'));

  it('Scenario: The seed after the sync', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(auditCodes(roles.Admin?.codes)).toStrictEqual(['audit.view']);
    expect(auditCodes(roles.Manager?.codes)).toStrictEqual(['audit.view']);
    expect(auditCodes(roles.Barber?.codes)).toStrictEqual([]);
    const entry = await prisma.permissions.findUnique({ where: { code: 'audit.view' } });
    expect(entry).toMatchObject({ module: 'audit', action: 'view' });
  });
});

// add-booking-cancel-reasons task 1.2 — spec "Four cancel-reason permission codes exist at company
// level" (Part 3 §7 · ADR-011 · ADR-012 · D-ROLE-09 · P1-RULE-12): the sync gives all four to the
// company-admin role; the Manager and Barber seed sets hold none. GET /v1/me: me.int.test.ts.
describe('add-booking-cancel-reasons · booking · Four cancel-reason permission codes exist at company level', () => {
  it('Scenario: The admin holds the four codes · Manager and barber hold none', async () => {
    await firstStart();
    const roles = await roleCodes();
    const reasons = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('booking_cancel_reason.'));
    expect(reasons('Admin')).toStrictEqual([
      'booking_cancel_reason.create',
      'booking_cancel_reason.delete',
      'booking_cancel_reason.update',
      'booking_cancel_reason.view',
    ]);
    expect(reasons('Manager')).toStrictEqual([]);
    expect(reasons('Barber')).toStrictEqual([]);
  });
});

// add-attendance-clock task 1.2 — spec "The branch QR module has three permission codes" (Part 5 §14 ·
// ADR-011 · ADR-012 · D-ROLE-09 · P1-RULE-12).
describe('add-attendance-clock · attendance · The branch QR module has three permission codes', () => {
  it('Scenario: The role seeds', async () => {
    await firstStart();
    const roles = await roleCodes();
    const qr = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('attendance_qr.'));
    expect(qr('Admin')).toStrictEqual([
      'attendance_qr.create',
      'attendance_qr.delete',
      'attendance_qr.view',
    ]);
    expect(qr('Manager')).toStrictEqual(['attendance_qr.create', 'attendance_qr.view']);
    expect(qr('Barber')).toStrictEqual([]);
  });
});

describe('add-foundation-auth-access · access · A company admin holds all five role codes at company scope and receives every new code', () => {
  it('Scenario: The seed admin qualifies · A manager with one role code does not qualify', async () => {
    await firstStart();
    const roles = await roleCodes();
    const admin = t.app.get(CompanyAdmin);
    expect(admin.isCompanyAdminRole(roles.Admin?.codes ?? [])).toBe(true);
    expect(admin.isCompanyAdminRole(roles.Manager?.codes ?? [])).toBe(false);
    expect(await admin.isCompanyAdmin(await assign(roles.Admin?.id ?? ''))).toBe(true);
    const b3 = randomUUID();
    const company = await prisma.companies.findFirstOrThrow();
    await prisma.branches.create({
      data: { id: b3, company_id: company.id, code: 'B3', name_mm: 'B3' },
    });
    expect(
      await admin.isCompanyAdmin(await assign(roles.Manager?.id ?? '', { branchId: b3 })),
    ).toBe(false);
  });

  it('Scenario: Four of the five codes are not enough', async () => {
    await firstStart();
    const company = await prisma.companies.findFirstOrThrow();
    const role = randomUUID();
    await prisma.roles.create({ data: { id: role, company_id: company.id, name_mm: 'four' } });
    const four = await prisma.permissions.findMany({
      where: { code: { in: ['role.view', 'role.create', 'role.update', 'role.assign'] } },
    });
    await prisma.role_permissions.createMany({
      data: four.map((p) => ({ id: randomUUID(), role_id: role, permission_id: p.id })),
    });
    const admin = t.app.get(CompanyAdmin);
    expect(admin.isCompanyAdminRole(four.map((p) => p.code))).toBe(false);
    expect(await admin.isCompanyAdmin(await assign(role))).toBe(false);
  });

  it('Scenario: All five codes at branch scope are not enough', async () => {
    await firstStart();
    const company = await prisma.companies.findFirstOrThrow();
    const b1 = randomUUID();
    await prisma.branches.create({
      data: { id: b1, company_id: company.id, code: 'B1', name_mm: 'B1' },
    });
    const zaw = await assign((await roleCodes()).Admin?.id ?? '', { branchId: b1 });
    expect(await t.app.get(CompanyAdmin).isCompanyAdmin(zaw)).toBe(false);
  });

  it('Scenario: A newly deployed code reaches the admin role only', async () => {
    await firstStart();
    const extra = {
      code: 'fixture.view',
      module: 'fixture',
      action: 'view',
      kind: 'crud' as const,
      level: 'branch' as const,
      label_key: 'permission.fixture.view',
      description: 'fixture · view',
    };
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, [...PERMISSIONS, extra]));
    const roles = await roleCodes();
    expect(roles.Admin?.codes).toHaveLength(PERMISSIONS.length + 1);
    expect(roles.Admin?.codes).toContain('fixture.view');
    expect(roles.Manager?.codes).toHaveLength(MANAGER.length);
    const rows = await prisma.audit_events.findMany({ where: { action: 'role.permissions_set' } });
    expect(rows).toMatchObject([
      {
        source: AuditSource.SYSTEM_JOB,
        actor_user_id: null,
        entity_id: roles.Admin?.id,
        after_data: { added: ['fixture.view'] },
      },
    ]);
  });
});

// add-service-catalogue tasks 1.2 / 1.3 — services-pricing "The service module has four permission
// codes" (Part 2 §12 · API-PERM-06 #7 c · D-ROLE-09 · design D3).
describe('add-service-catalogue · services-pricing · The service module has four permission codes', () => {
  const SERVICE_CODES = ['service.create', 'service.delete', 'service.update', 'service.view'];
  const serviceCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('service.'));

  it('Scenario: The Manager seed — a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(serviceCodes(roles.Admin?.codes)).toStrictEqual(SERVICE_CODES);
    expect(serviceCodes(roles.Manager?.codes)).toStrictEqual(['service.update', 'service.view']);
    expect(serviceCodes(roles.Barber?.codes)).toStrictEqual([]);
  });

  it('the catalogue sync gives the four codes to a company-admin role created before them', async () => {
    await firstStart();
    // The database as a deploy before this change left it: no service code, no link to one.
    const before = { permissions: { module: 'service' } };
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.role_permissions.deleteMany({ where: before });
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.permissions.deleteMany({ where: { module: 'service' } });
    expect(serviceCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(serviceCodes(roles.Admin?.codes)).toStrictEqual(SERVICE_CODES);
    expect(serviceCodes(roles.Manager?.codes)).toStrictEqual([]);
    expect(serviceCodes(roles.Barber?.codes)).toStrictEqual([]);
  });
});

// add-product-catalogue tasks 1.2 / 1.3 — inventory "The product catalogue has twelve permission codes"
// (Part 6 §10 · API-PERM-06 #7 c · D-ROLE-09 · design D3).
describe('add-product-catalogue · inventory · The product catalogue has twelve permission codes', () => {
  const MODULES = ['product.', 'supplier.', 'stock_adjustment_reason.'];
  const ALL_TWELVE = MODULES.flatMap((module) =>
    ['create', 'delete', 'update', 'view'].map((action) => `${module}${action}`),
  ).sort();
  const catalogueCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => MODULES.some((module) => code.startsWith(module)));

  it('Scenario: The Manager seed reads the masters only — a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(catalogueCodes(roles.Admin?.codes)).toStrictEqual(ALL_TWELVE);
    expect(catalogueCodes(roles.Manager?.codes)).toStrictEqual(['product.view', 'supplier.view']);
    expect(catalogueCodes(roles.Barber?.codes)).toStrictEqual([]);
  });

  it('the catalogue sync gives the twelve codes to a company-admin role created before them', async () => {
    await firstStart();
    // The database as a deploy before this change left it: no such code, no link to one.
    const modules = ['product', 'supplier', 'stock_adjustment_reason'];
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.role_permissions.deleteMany({
      where: { permissions: { module: { in: modules } } },
    });
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.permissions.deleteMany({ where: { module: { in: modules } } });
    expect(catalogueCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(catalogueCodes(roles.Admin?.codes)).toStrictEqual(ALL_TWELVE);
    expect(catalogueCodes(roles.Manager?.codes)).toStrictEqual([]);
    expect(catalogueCodes(roles.Barber?.codes)).toStrictEqual([]);
  });
});

// add-expenses-incomes task 1.2 — finance-closing "Ten expense and income permission codes exist at mixed
// level" (Part 7 §10 · D-ROLE-09): the Admin holds all ten, the Manager six, the Barber none.
describe('add-expenses-incomes · finance-closing · Ten expense and income permission codes', () => {
  const ledger = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => /^(expense|income)\./.test(code));

  it('Scenario: Admin holds ten, Manager six, Barber none — a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(ledger(roles.Admin?.codes)).toHaveLength(10);
    expect(ledger(roles.Manager?.codes)).toStrictEqual(
      [
        'expense.create',
        'expense.update',
        'expense.view',
        'income.create',
        'income.update',
        'income.view',
      ].sort(),
    );
    expect(ledger(roles.Barber?.codes)).toStrictEqual([]);
  });
});

// add-pnl task 1.2 — finance-closing "The code pnl.view exists at mixed level and the Manager holds it" (Part 7 §10 ·
// D-ROLE-09 · ADR-011): the Admin holds it (the catalogue sync), the Manager holds it, the Barber does not.
describe('add-pnl · finance-closing · The code pnl.view and the seed roles', () => {
  it('Scenario: Admin and Manager hold pnl.view, Barber does not — a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(roles.Admin?.codes).toContain('pnl.view');
    expect(roles.Manager?.codes).toContain('pnl.view');
    expect(roles.Barber?.codes).not.toContain('pnl.view');
  });
});

// add-stock-levels-usage task 1.3 — inventory "Stock has four permission codes of this change" (Part 6 §10 ·
// API-PERM-06 · D-ROLE-09 · D-STK-04): the Admin holds all four (the catalogue sync), the Manager all four
// for its branches, the Barber `stock.usage` only.
describe('add-stock-levels-usage · inventory · Stock has four permission codes of this change', () => {
  const FOUR = ['stock.adjust', 'stock.update', 'stock.usage', 'stock.view'];
  // `stock.count` belongs to add-stock-counts (its own describe below).
  const stockCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('stock.') && code !== 'stock.count');

  it('Scenario: The seed roles on a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(stockCodes(roles.Admin?.codes)).toStrictEqual(FOUR);
    expect(stockCodes(roles.Manager?.codes)).toStrictEqual(FOUR);
    expect(stockCodes(roles.Barber?.codes)).toStrictEqual(['stock.usage']);
  });

  it('the catalogue sync gives the four codes to a company-admin role created before them', async () => {
    await firstStart();
    // The database as a deploy before this change left it: no stock code, no link to one.
    // hard-delete: CG-TEST-09 — the links and codes of a database as a deploy before this change left it
    await prisma.role_permissions.deleteMany({
      where: { permissions: { module: 'stock' } },
    });
    // hard-delete: CG-TEST-09 — the same database: the stock codes are not there yet
    await prisma.permissions.deleteMany({ where: { module: 'stock' } });
    expect(stockCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(stockCodes(roles.Admin?.codes)).toStrictEqual(FOUR);
    expect(stockCodes(roles.Manager?.codes)).toStrictEqual([]);
    expect(stockCodes(roles.Barber?.codes)).toStrictEqual([]);
  });
});

// add-stock-transfers task 1.2 — inventory "Transfers have six permission codes" (Part 6 §10 · API-PERM-06 ·
// D-ROLE-09): the Admin holds all six (the catalogue sync), the Manager all six for its branches, the Barber none.
describe('add-stock-transfers · inventory · Transfers have six permission codes', () => {
  const SIX = [
    'transfer.create',
    'transfer.delete',
    'transfer.receive',
    'transfer.send',
    'transfer.update',
    'transfer.view',
  ];
  const transferCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('transfer.'));

  it('Scenario: The seed roles on a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(transferCodes(roles.Admin?.codes)).toStrictEqual(SIX);
    expect(transferCodes(roles.Manager?.codes)).toStrictEqual(SIX);
    expect(transferCodes(roles.Barber?.codes)).toStrictEqual([]);
  });

  it('the catalogue sync gives the six codes to a company-admin role created before them', async () => {
    await firstStart();
    // hard-delete: CG-TEST-09 — the links of a database as a deploy before this change left it
    await prisma.role_permissions.deleteMany({ where: { permissions: { module: 'transfer' } } });
    // hard-delete: CG-TEST-09 — the same database: the transfer codes are not there yet
    await prisma.permissions.deleteMany({ where: { module: 'transfer' } });
    expect(transferCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(transferCodes(roles.Admin?.codes)).toStrictEqual(SIX);
    expect(transferCodes(roles.Manager?.codes)).toStrictEqual([]);
  });
});

// add-data-export task 1.2 — spec "The code `data.export` is a special, mixed code held by Admin only"
// (Part 8 §16 · P8-RULE-01 · D-ROLE-09): the catalogue sync gives it to the company-admin role; the seed
// Manager and Barber get nothing that starts with `data.`.
describe('add-data-export · data-management · The code data.export is held by Admin only', () => {
  it('Scenario: The seed matrix', async () => {
    await firstStart();
    const roles = await roleCodes();
    const data = (role: string) =>
      (roles[role]?.codes ?? []).filter((code) => code.startsWith('data.'));
    expect(data('Admin')).toStrictEqual(['data.export']);
    expect(data('Manager')).toStrictEqual([]);
    expect(data('Barber')).toStrictEqual([]);
  });
});

// add-purchases task 1.2 — inventory "Purchases have five permission codes" (Part 6 §10 · API-PERM-06 · D-ROLE-09 ·
// owner D2): the Admin holds all five (the catalogue sync), the Manager the four CRUD codes and not `purchase.post`,
// the Barber none.
describe('add-purchases · inventory · Purchases have five permission codes', () => {
  const FIVE = [
    'purchase.create',
    'purchase.delete',
    'purchase.post',
    'purchase.update',
    'purchase.view',
  ];
  const purchaseCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('purchase.'));

  it('Scenario: The seed roles on a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(purchaseCodes(roles.Admin?.codes)).toStrictEqual(FIVE);
    expect(purchaseCodes(roles.Manager?.codes)).toStrictEqual(
      FIVE.filter((code) => code !== 'purchase.post'),
    );
    expect(purchaseCodes(roles.Barber?.codes)).toStrictEqual([]);
  });

  it('the catalogue sync gives the five codes to a company-admin role created before them', async () => {
    await firstStart();
    // hard-delete: CG-TEST-09 — the links of a database as a deploy before this change left it
    await prisma.role_permissions.deleteMany({ where: { permissions: { module: 'purchase' } } });
    // hard-delete: CG-TEST-09 — the same database: the purchase codes are not there yet
    await prisma.permissions.deleteMany({ where: { module: 'purchase' } });
    expect(purchaseCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(purchaseCodes(roles.Admin?.codes)).toStrictEqual(FIVE);
    expect(purchaseCodes(roles.Manager?.codes)).toStrictEqual([]);
  });
});

// add-stock-counts task 1.2 — inventory "Stock counts have one permission code" (Part 6 §10 · API-PERM-06 ·
// D-ROLE-09 · owner D9): the Admin holds `stock.count` (the catalogue sync), the Manager for its branches, the
// Barber not.
describe('add-stock-counts · inventory · Stock counts have one permission code', () => {
  const countCode = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code === 'stock.count');

  it('Scenario: The seed roles on a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(countCode(roles.Admin?.codes)).toStrictEqual(['stock.count']);
    expect(countCode(roles.Manager?.codes)).toStrictEqual(['stock.count']);
    expect(countCode(roles.Barber?.codes)).toStrictEqual([]);
  });

  it('the catalogue sync gives the code to a company-admin role created before it', async () => {
    await firstStart();
    // hard-delete: CG-TEST-09 — the links of a database as a deploy before this change left it
    await prisma.role_permissions.deleteMany({ where: { permissions: { code: 'stock.count' } } });
    // hard-delete: CG-TEST-09 — the same database: the code is not there yet
    await prisma.permissions.deleteMany({ where: { code: 'stock.count' } });
    expect(countCode((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(countCode(roles.Admin?.codes)).toStrictEqual(['stock.count']);
    expect(countCode(roles.Manager?.codes)).toStrictEqual([]);
  });
});

// add-staff-booking task 1.3 — booking "Four booking permission codes exist and the seed roles hold them" (Part 3 §7 ·
// API-PERM-06 · D-ROLE-09 · owner #9): the Admin holds all four (the catalogue sync), the Manager all four for its
// branches, the Barber `booking.view` only.
describe('add-staff-booking · booking · Four booking permission codes exist', () => {
  const FOUR = ['booking.create', 'booking.delete', 'booking.update', 'booking.view'];
  // `booking_cancel_reason.*` is another module: match the dot after `booking`.
  const bookingCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('booking.'));

  it('Scenario: The seed on a fresh database', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(bookingCodes(roles.Admin?.codes)).toStrictEqual(FOUR);
    expect(bookingCodes(roles.Manager?.codes)).toStrictEqual(FOUR);
    expect(bookingCodes(roles.Barber?.codes)).toStrictEqual(['booking.view']);
  });

  it('the catalogue sync gives the four codes to a company-admin role created before them', async () => {
    await firstStart();
    // hard-delete: CG-TEST-09 — the links of a database as a deploy before this change left it
    await prisma.role_permissions.deleteMany({ where: { permissions: { module: 'booking' } } });
    // hard-delete: CG-TEST-09 — the same database: the booking codes are not there yet
    await prisma.permissions.deleteMany({ where: { module: 'booking' } });
    expect(bookingCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(bookingCodes(roles.Admin?.codes)).toStrictEqual(FOUR);
    expect(bookingCodes(roles.Manager?.codes)).toStrictEqual([]);
    expect(bookingCodes(roles.Barber?.codes)).toStrictEqual([]);
  });
});

// add-cash-outs-returns task 1.2 — finance-closing "Five cash-out permission codes exist at branch level"
// (Part 7 §10 · API-PERM-06 · D-ROLE-09): the Admin holds all five (the catalogue sync), the Manager all five
// for its branches, the Barber none.
describe('add-cash-outs-returns · finance-closing · Five cash-out permission codes exist at branch level', () => {
  const FIVE = [
    'cashout.create',
    'cashout.delete',
    'cashout.return',
    'cashout.update',
    'cashout.view',
  ];
  const cashoutCodes = (codes: readonly string[] | undefined) =>
    (codes ?? []).filter((code) => code.startsWith('cashout.'));

  it('Scenario: The seed roles on a database without roles', async () => {
    await firstStart();
    const roles = await roleCodes();
    expect(cashoutCodes(roles.Admin?.codes)).toStrictEqual(FIVE);
    expect(cashoutCodes(roles.Manager?.codes)).toStrictEqual(FIVE);
    expect(cashoutCodes(roles.Barber?.codes)).toStrictEqual([]);
  });

  it('the catalogue sync gives the five codes to a company-admin role created before them', async () => {
    await firstStart();
    // hard-delete: CG-TEST-09 — the links and codes of a database as a deploy before this change left it
    await prisma.role_permissions.deleteMany({ where: { permissions: { module: 'cashout' } } });
    // hard-delete: CG-TEST-09 — the same database: the cash-out codes are not there yet
    await prisma.permissions.deleteMany({ where: { module: 'cashout' } });
    expect(cashoutCodes((await roleCodes()).Admin?.codes)).toStrictEqual([]);
    await runner.run((tx) => t.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
    const roles = await roleCodes();
    expect(cashoutCodes(roles.Admin?.codes)).toStrictEqual(FIVE);
    expect(cashoutCodes(roles.Manager?.codes)).toStrictEqual([]);
    expect(cashoutCodes(roles.Barber?.codes)).toStrictEqual([]);
  });
});
