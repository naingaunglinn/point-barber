import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { PlanRow, PlanUse, TierRow } from '../dto/commission-dto.js';

// Tables `commission_plans` and `commission_plan_tiers`, written only by `commission` (ADR-001 rule 1 ·
// CG-ARCH-02 · add-commission-plans design D1): the plan reads and the create. Every read of a set asks
// for `take: READ_ROW_CEILING + 1` and passes through `assertWithinCeiling` (CG-PERF-02).

/** A plan with its tiers in `tier_order`. */
export interface PlanWithTiers extends PlanRow {
  readonly tiers: readonly TierRow[];
}

/** The members a create stores (P5.COM.02). */
export interface PlanInsert {
  readonly id: string;
  readonly company_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly description_mm: string | null;
  readonly status: number;
}

export interface TierInsert {
  readonly id: string;
  readonly tier_order: number;
  readonly from_amount: bigint;
  readonly to_amount: bigint | null;
  readonly rate_percent: string;
}

const PLAN = {
  id: true,
  name_mm: true,
  name_en: true,
  description_mm: true,
  status: true,
  archived_at: true,
  created_at: true,
  updated_at: true,
  commission_plan_tiers: {
    orderBy: { tier_order: 'asc' },
    select: { tier_order: true, from_amount: true, to_amount: true, rate_percent: true },
    take: 11,
  },
} as const;

const flatten = ({
  commission_plan_tiers: tiers,
  ...plan
}: PlanRow & { commission_plan_tiers: TierRow[] }): PlanWithTiers => ({ ...plan, tiers });

@Injectable()
export class CommissionPlansRepository {
  /** The plans of `statuses`, archived ones only when asked, by `name_mm` then `id` (P5.COM.01). */
  async list(
    tx: Tx,
    companyId: string,
    filter: { readonly statuses: readonly number[]; readonly includeArchived: boolean },
  ): Promise<PlanWithTiers[]> {
    const rows = await tx.commission_plans.findMany({
      where: {
        company_id: companyId,
        status: { in: [...filter.statuses] },
        ...(filter.includeArchived ? {} : { archived_at: null }),
      },
      orderBy: [{ name_mm: 'asc' }, { id: 'asc' }],
      select: PLAN,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'commission plans list').map(flatten);
  }

  async find(tx: Tx, companyId: string, id: string): Promise<PlanWithTiers | null> {
    const row = await tx.commission_plans.findFirst({
      where: { id, company_id: companyId },
      select: PLAN,
    });
    return row === null ? null : flatten(row);
  }

  /** The plan row `FOR UPDATE` (design D4: every plan write), then the plan with its tiers; null = no such plan. */
  async lockForUpdate(tx: Tx, companyId: string, id: string): Promise<PlanWithTiers | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM commission_plans
      WHERE id = ${id}::uuid AND company_id = ${companyId}::uuid
      FOR UPDATE`;
    return locked.length === 0 ? null : this.find(tx, companyId, id);
  }

  /** The plan row `FOR SHARE` (a copy reads the source and changes nothing of it), then the plan. */
  async lockForShare(tx: Tx, companyId: string, id: string): Promise<PlanWithTiers | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM commission_plans
      WHERE id = ${id}::uuid AND company_id = ${companyId}::uuid
      FOR SHARE`;
    return locked.length === 0 ? null : this.find(tx, companyId, id);
  }

  /** The plan members a PATCH, an archive or a restore writes; `updated_at` always moves (API-IDEM-04). */
  async updateFields(
    tx: Tx,
    id: string,
    fields: {
      readonly name_mm?: string;
      readonly name_en?: string | null;
      readonly description_mm?: string | null;
      readonly status?: number;
      readonly archived_at?: Date | null;
    },
    now: Date,
  ): Promise<void> {
    await tx.commission_plans.update({
      where: { id },
      data: { ...fields, updated_at: now },
      select: { id: true },
    });
  }

  /** Step 1 of a replacement (design D7): the rows above the new count go first. */
  async deleteTiersAbove(tx: Tx, planId: string, count: number): Promise<void> {
    // hard-delete: D-DAT-05 — owner CP1 = A: surplus tiers of a never-assigned plan, before-image in the audit row
    await tx.commission_plan_tiers.deleteMany({
      where: { commission_plan_id: planId, tier_order: { gt: count } },
    });
  }

  /** Step 2: one tier updated in place by its `tier_order`. */
  async updateTier(tx: Tx, planId: string, tier: Omit<TierInsert, 'id'>): Promise<void> {
    await tx.commission_plan_tiers.updateMany({
      where: { commission_plan_id: planId, tier_order: tier.tier_order },
      data: {
        from_amount: tier.from_amount,
        to_amount: tier.to_amount,
        rate_percent: tier.rate_percent,
      },
    });
  }

  /** Step 3: the tiers above the old count, ascending. */
  async insertTiers(tx: Tx, planId: string, tiers: readonly TierInsert[]): Promise<void> {
    for (const tier of tiers) {
      await tx.commission_plan_tiers.create({
        data: { ...tier, commission_plan_id: planId },
        select: { id: true },
      });
    }
  }

  /** Whether a non-archived plan other than `exceptId` holds `name_mm` (the unique index decides a race). */
  async nameTaken(tx: Tx, companyId: string, name: string, exceptId?: string): Promise<boolean> {
    const row = await tx.commission_plans.findFirst({
      where: {
        company_id: companyId,
        name_mm: name,
        archived_at: null,
        ...(exceptId === undefined ? {} : { id: { not: exceptId } }),
      },
      select: { id: true },
    });
    return row !== null;
  }

  /** `{ id, name_mm, name_en }` of the plans, keyed by id (the plan reference of an assignment). */
  async namesOf(
    tx: Tx,
    planIds: readonly string[],
  ): Promise<Map<string, { id: string; name_mm: string; name_en: string | null }>> {
    const rows = await tx.commission_plans.findMany({
      where: { id: { in: [...planIds] } },
      select: { id: true, name_mm: true, name_en: true },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** The number of plans of the company, archived ones included (the base-seed rule of D10). */
  count(tx: Tx, companyId: string): Promise<number> {
    return tx.commission_plans.count({ where: { company_id: companyId } });
  }

  /** The plan and its tiers in one transaction (tiers inserted ascending by `tier_order`). */
  async insertWithTiers(
    tx: Tx,
    plan: PlanInsert,
    tiers: readonly TierInsert[],
    now: Date,
  ): Promise<PlanWithTiers> {
    await tx.commission_plans.create({
      data: { ...plan, created_at: now, updated_at: now },
      select: { id: true },
    });
    for (const tier of tiers) {
      await tx.commission_plan_tiers.create({
        data: { ...tier, commission_plan_id: plan.id },
        select: { id: true },
      });
    }
    const row = await this.find(tx, plan.company_id, plan.id);
    if (row === null) throw new Error('commission plan vanished inside its own transaction');
    return row;
  }

  /**
   * The assignment flags of `planIds` (P5.COM.01): `in_use` = any row references the plan, withdrawn or
   * ended ones included; `active_assignment_count` = the non-archived rows open or future on `today`.
   */
  async useOf(tx: Tx, planIds: readonly string[], today: Date): Promise<Map<string, PlanUse>> {
    if (planIds.length === 0) return new Map();
    const [referenced, active] = await Promise.all([
      tx.employee_commission_plans.groupBy({
        by: ['commission_plan_id'],
        where: { commission_plan_id: { in: [...planIds] } },
      }),
      tx.employee_commission_plans.groupBy({
        by: ['commission_plan_id'],
        where: {
          commission_plan_id: { in: [...planIds] },
          archived_at: null,
          OR: [{ effective_to: null }, { effective_to: { gte: today } }],
        },
        _count: { _all: true },
      }),
    ]);
    const counts = new Map(active.map((row) => [row.commission_plan_id, row._count._all]));
    return new Map(
      referenced.map((row) => [
        row.commission_plan_id,
        { in_use: true, active_assignment_count: counts.get(row.commission_plan_id) ?? 0 },
      ]),
    );
  }
}
