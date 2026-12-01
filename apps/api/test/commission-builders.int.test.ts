import { SaleItemLineType, SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  FLAT_TIERS,
  POINT_V2_TIERS,
  buildAssignment,
  buildCommissionPlan,
  buildCommissionResult,
  buildFinalizedRun,
  buildSaleLine,
} from './builders/commission.js';
import { grantCommissionRole } from './helpers/commission-roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans tasks 1.8 and 1.9 (design D10 · spec-fixtures §2 · §3) — each builder writes the rows it
// names and the DB Part 4 / Part 5 checks accept them; the test roles hold the codes of the access matrix.
const { branches, employees } = FIXTURE_IDS;
let t: SeededApp;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
});
afterAll(async () => {
  await t.close();
});

describe('add-commission-plans · plan, assignment, run and result builders', () => {
  it('buildCommissionPlan: "Point v2" with its two tiers numbered 1 and 2, ACTIVE', async () => {
    const { planId } = await buildCommissionPlan(t.prisma);
    const plan = await t.prisma.commission_plans.findUniqueOrThrow({
      where: { id: planId },
      select: {
        name_mm: true,
        status: true,
        archived_at: true,
        commission_plan_tiers: {
          orderBy: { tier_order: 'asc' },
          select: { tier_order: true, from_amount: true, to_amount: true, rate_percent: true },
        },
      },
    });
    expect(plan.name_mm).toBe('Point v2');
    expect(plan.status).toBe(1);
    expect(plan.archived_at).toBeNull();
    expect(
      plan.commission_plan_tiers.map((tier) => [
        tier.tier_order,
        tier.from_amount,
        tier.to_amount,
        Number(tier.rate_percent),
      ]),
    ).toStrictEqual(
      POINT_V2_TIERS.map((tier, index) => [
        index + 1,
        BigInt(tier.from),
        tier.to === null ? null : BigInt(tier.to),
        tier.rate,
      ]),
    );
  });

  it('buildCommissionPlan: "Flat 12.5" with one open tier, archived when asked', async () => {
    const { planId, tierIds } = await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      tiers: FLAT_TIERS,
      archivedAt: new Date('2026-10-01T09:00:00+06:30'),
    });
    expect(tierIds).toHaveLength(1);
    const plan = await t.prisma.commission_plans.findUniqueOrThrow({ where: { id: planId } });
    expect(plan.archived_at).not.toBeNull();
  });

  it('buildAssignment: Ko Aung open from 01/Sep, all branches; Ko Min closed 30/Sep at B3', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, { name: 'Plan for assignments' });
    const open = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: planId,
      from: '2026-09-01',
    });
    const closed = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: planId,
      from: '2026-09-01',
      to: '2026-09-30',
      branch: branches.B3,
    });
    const rows = await t.prisma.employee_commission_plans.findMany({
      where: { id: { in: [open, closed] } },
      select: {
        id: true,
        employee_id: true,
        branch_id: true,
        effective_to: true,
        archived_at: true,
      },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get(open)).toMatchObject({
      employee_id: employees.E004,
      branch_id: null,
      effective_to: null,
      archived_at: null,
    });
    expect(byId.get(closed)).toMatchObject({
      employee_id: employees.E005,
      branch_id: branches.B3,
      effective_to: new Date('2026-09-30T00:00:00Z'),
    });
  });

  it('buildAssignment: an archive writes the time, the user and the reason together', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, { name: 'Plan for archive' });
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: planId,
      from: '2026-10-01',
      archive: { reason: 'Wrong plan' },
    });
    const row = await t.prisma.employee_commission_plans.findUniqueOrThrow({ where: { id } });
    expect(row.archive_reason).toBe('Wrong plan');
    expect(row.archived_by_user_id).toBe(FIXTURE_IDS.users.E001);
    expect(row.archived_at?.toISOString()).toBe('2026-10-05T03:00:00.000Z');
  });

  it.each([3, 4, 5] as const)('buildFinalizedRun: status %i freezes its period', async (status) => {
    const run = await buildFinalizedRun(t.prisma, {
      start: `2025-0${status}-01`,
      end: `2025-0${status}-28`,
      status,
    });
    const row = await t.prisma.payroll_runs.findUniqueOrThrow({ where: { id: run } });
    expect(row.status).toBe(status);
    expect(row.finalized_at).not.toBeNull();
  });

  it('buildCommissionResult: links a run to an assignment', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, { name: 'Plan for result' });
    const assignment = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: planId,
      from: '2025-01-01',
      to: '2025-01-31',
    });
    const run = await buildFinalizedRun(t.prisma, { start: '2025-01-01', end: '2025-01-31' });
    const result = await buildCommissionResult(t.prisma, {
      run,
      employee: 'E004',
      assignment,
      base: 32_000,
      commission: 4_800,
    });
    const row = await t.prisma.commission_results.findUniqueOrThrow({ where: { id: result } });
    expect(row).toMatchObject({
      payroll_run_id: run,
      employee_commission_plan_id: assignment,
      employee_id: employees.E004,
    });
    expect(row.commission_amount).toBe(4_800n);
  });
});

describe('add-commission-plans · buildSaleLine', () => {
  it('a FINISHED SERVICE line with the MMT business date of its finish time', async () => {
    const { itemId, saleId } = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      finishedAt: new Date('2026-09-20T23:59:00+06:30'),
    });
    const item = await t.prisma.sale_items.findUniqueOrThrow({ where: { id: itemId } });
    const sale = await t.prisma.sales.findUniqueOrThrow({ where: { id: saleId } });
    expect(item).toMatchObject({
      line_type: SaleItemLineType.SERVICE,
      performed_by_employee_id: employees.E004,
    });
    expect(item.line_total_amount).toBe(10_000n);
    expect(sale.status).toBe(SaleStatus.FINISHED);
    expect(sale.business_date).toStrictEqual(new Date('2026-09-20T00:00:00.000Z'));
  });

  it('TRANSPORT_FEE and PRODUCT lines carry no performer; an OPEN and a CANCELLED sale have no receipt', async () => {
    const fee = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      lineType: SaleItemLineType.TRANSPORT_FEE,
      amount: 3_000,
    });
    const product = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      lineType: SaleItemLineType.PRODUCT,
      amount: 5_000,
    });
    const open = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      status: SaleStatus.OPEN,
    });
    const cancelled = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      status: SaleStatus.CANCELLED,
    });
    const items = await t.prisma.sale_items.findMany({
      where: { id: { in: [fee.itemId, product.itemId] } },
      select: { line_type: true, performed_by_employee_id: true },
      orderBy: { line_type: 'asc' },
    });
    expect(items).toStrictEqual([
      { line_type: SaleItemLineType.PRODUCT, performed_by_employee_id: null },
      { line_type: SaleItemLineType.TRANSPORT_FEE, performed_by_employee_id: null },
    ]);
    const sales = await t.prisma.sales.findMany({
      where: { id: { in: [open.saleId, cancelled.saleId] } },
      select: { id: true, status: true, receipt_number: true },
    });
    expect(
      Object.fromEntries(sales.map((sale) => [sale.id, [sale.status, sale.receipt_number]])),
    ).toStrictEqual({
      [open.saleId]: [SaleStatus.OPEN, null],
      [cancelled.saleId]: [SaleStatus.CANCELLED, null],
    });
  });

  it('a removed line, a discount of 2,000, a refund item of 4,000 and a PERFORMER adjustment', async () => {
    const removed = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      removed: true,
    });
    const discounted = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      discount: 2_000,
    });
    const refunded = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      refund: 4_000,
      performerAdjustment: 'E005',
    });
    const removedRow = await t.prisma.sale_items.findUniqueOrThrow({
      where: { id: removed.itemId },
    });
    expect(removedRow.removed_at).not.toBeNull();
    const discountRow = await t.prisma.sale_items.findUniqueOrThrow({
      where: { id: discounted.itemId },
    });
    expect(discountRow.line_total_amount).toBe(8_000n);
    const refundItem = await t.prisma.refund_items.findUniqueOrThrow({
      where: { id: refunded.refundItemId ?? '' },
    });
    expect([refundItem.sale_item_id, refundItem.amount]).toStrictEqual([refunded.itemId, 4_000n]);
    const adjustment = await t.prisma.sale_adjustments.findFirstOrThrow({
      where: { sale_item_id: refunded.itemId },
    });
    expect([adjustment.adjustment_type, adjustment.new_employee_id]).toStrictEqual([
      2,
      employees.E005,
    ]);
  });
});

describe('add-commission-plans · the test roles and fixture module 320', () => {
  const codesOf = async (employeeId: string): Promise<string[]> => {
    const rows = await t.prisma.$queryRaw<{ code: string }[]>`
      SELECT p.code FROM employee_roles er
      JOIN role_permissions rp ON rp.role_id = er.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE er.employee_id = ${employeeId}::uuid AND p.code LIKE 'commission.%'
      ORDER BY p.code`;
    return rows.map((row) => row.code);
  };

  it('Ko Zaw gets "Commission editor" at B1: the five codes, a branch scope', async () => {
    const { assignmentId } = await grantCommissionRole(t.prisma, 'E003', 'editor', 'B1');
    expect(await codesOf(employees.E003)).toStrictEqual([
      'commission.assign',
      'commission.create',
      'commission.delete',
      'commission.update',
      'commission.view',
    ]);
    const scope = await t.prisma.employee_roles.findUniqueOrThrow({
      where: { id: assignmentId },
      select: { scope_type: true, employee_role_branches: { select: { branch_id: true } } },
    });
    expect(scope.scope_type).toBe(2);
    expect(scope.employee_role_branches).toStrictEqual([{ branch_id: branches.B1 }]);
  });

  it('a viewer holds commission.view only; the assign-only holder is not E001', async () => {
    await grantCommissionRole(t.prisma, 'E006', 'viewer');
    await grantCommissionRole(t.prisma, 'E002', 'assign');
    expect(await codesOf(employees.E006)).toStrictEqual(['commission.view']);
    expect(await codesOf(employees.E002)).toStrictEqual(['commission.assign']);
  });

  it('module 320 wrote the two roles, and the seed Manager and Barber hold no commission code', async () => {
    const roles = await t.prisma.roles.findMany({
      where: { id: { in: Object.values(FIXTURE_IDS.roles) } },
      select: { name_en: true, role_permissions: { select: { id: true } } },
      orderBy: { name_en: 'asc' },
    });
    expect(roles.map((role) => [role.name_en, role.role_permissions.length])).toStrictEqual([
      ['Commission editor', 5],
      ['Commission viewer', 1],
    ]);
    const seeded = await t.prisma.role_permissions.count({
      where: {
        roles: { name_en: { in: ['Manager', 'Barber'] } },
        permissions: { code: { startsWith: 'commission.' } },
      },
    });
    expect(seeded).toBe(0);
  });
});
