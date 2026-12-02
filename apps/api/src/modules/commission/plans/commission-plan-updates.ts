import { Injectable } from '@nestjs/common';
import { type CommissionPlan, type CommissionPlanUpdate, ErrorCode } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { uniqueViolationIndex } from '../../../common/database/errors.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import {
  CommissionPlansRepository,
  type PlanWithTiers,
  type TierInsert,
} from '../repositories/commission-plans.repository.js';
import { CommissionPlanReads } from './commission-plan-reads.js';
import {
  NAME_INDEX,
  PLAN_ENTITY,
  assertNoZawgyi,
  blankToNull,
  planImage,
  tierRows,
} from './commission-plan-writes.js';
import { planTierReplacement } from './tier-replacement.js';

// P5.COM.04 — edit a plan: names, description, status and, for a never-assigned plan, the tiers
// (add-commission-plans design D4 · D7 · D8). One transaction under the plan row lock; the checks come after
// the lock: 404, the stale `expected_updated_at` to the millisecond (409 `conflict`), the frozen tiers (409
// `plan_in_use`), the name (409 `already_exists`), then only what changed — or nothing and no audit row.

export const PLAN_UPDATE = 'commission.plan_update';

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

/** The audit members that differ, as before and after images (the tiers go whole: the before-image of D7). */
function changedImages(
  stored: PlanWithTiers,
  updated: PlanWithTiers,
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const [from, to] = [planImage(stored), planImage(updated)];
  const keys = Object.keys(to).filter(
    (key) => JSON.stringify(to[key]) !== JSON.stringify(from[key]),
  );
  return {
    before: Object.fromEntries(keys.map((key) => [key, from[key]])),
    after: Object.fromEntries(keys.map((key) => [key, to[key]])),
  };
}

/** Whether the new rows describe the stored tiers (same order, range and rate). */
function sameTiers(stored: PlanWithTiers['tiers'], rows: readonly TierInsert[]): boolean {
  return (
    stored.length === rows.length &&
    stored.every((tier, index) => {
      const row = rows[index] as TierInsert;
      return (
        tier.from_amount === row.from_amount &&
        tier.to_amount === row.to_amount &&
        Number(tier.rate_percent.toString()) === Number(row.rate_percent)
      );
    })
  );
}

@Injectable()
export class CommissionPlanUpdates {
  constructor(
    private readonly repository: CommissionPlansRepository,
    private readonly reads: CommissionPlanReads,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  async update(tx: Tx, id: string, body: CommissionPlanUpdate): Promise<CommissionPlan> {
    assertNoZawgyi(body);
    const now = this.clock.now();
    const tiers = body.tiers === undefined ? undefined : tierRows(body.tiers, now);
    const companyId = await this.company.id(tx);
    const stored = isUuid(id) ? await this.repository.lockForUpdate(tx, companyId, id) : null;
    if (stored === null || stored.archived_at !== null) throw notFound();
    if (stored.updated_at.getTime() !== new Date(body.expected_updated_at).getTime()) {
      throw new ProblemException(ErrorCode.CONFLICT, 409);
    }
    if (tiers !== undefined) {
      const use = await this.reads.useOfOne(tx, id);
      if (use.in_use) {
        throw new ProblemException(ErrorCode.PLAN_IN_USE, 409, {
          context: { active_assignment_count: use.active_assignment_count },
        });
      }
    }
    const fields = {
      ...(body.name_mm !== undefined && body.name_mm !== stored.name_mm
        ? { name_mm: body.name_mm }
        : {}),
      ...(body.name_en !== undefined && blankToNull(body.name_en) !== stored.name_en
        ? { name_en: blankToNull(body.name_en) }
        : {}),
      ...(body.description_mm !== undefined &&
      blankToNull(body.description_mm) !== stored.description_mm
        ? { description_mm: blankToNull(body.description_mm) }
        : {}),
      ...(body.status !== undefined && body.status !== stored.status
        ? { status: body.status }
        : {}),
    };
    if (
      fields.name_mm !== undefined &&
      (await this.repository.nameTaken(tx, companyId, fields.name_mm, id))
    ) {
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    }
    const replacement = tiers === undefined ? null : planTierReplacement(stored.tiers, tiers);
    const tiersChanged = tiers !== undefined && !sameTiers(stored.tiers, tiers);
    if (Object.keys(fields).length === 0 && !tiersChanged) {
      this.audit.skip();
      const [dto] = await this.reads.present(tx, [stored]);
      if (dto === undefined) throw new Error('commission plan DTO missing');
      return dto;
    }
    try {
      await this.repository.updateFields(tx, id, fields, now);
      if (replacement !== null && tiersChanged) {
        await this.repository.deleteTiersAbove(tx, id, replacement.deleteAbove);
        for (const tier of replacement.updates) await this.repository.updateTier(tx, id, tier);
        await this.repository.insertTiers(
          tx,
          id,
          replacement.inserts.map((tier) => ({ ...tier, id: uuidV7(now.getTime()) })),
        );
      }
    } catch (error) {
      if (uniqueViolationIndex(error) === NAME_INDEX) {
        throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
      }
      throw error;
    }
    const after = await this.repository.find(tx, companyId, id);
    if (after === null) throw new Error('commission plan vanished inside its own transaction');
    await this.audit.emit({
      action: PLAN_UPDATE,
      entity_type: PLAN_ENTITY,
      entity_id: id,
      branch_id: null,
      ...changedImages(stored, after),
    });
    const [dto] = await this.reads.present(tx, [after]);
    if (dto === undefined) throw new Error('commission plan DTO missing');
    return dto;
  }
}
