import { Injectable } from '@nestjs/common';
import {
  type CommissionPlan,
  type CommissionPlanNewVersion,
  CommissionLimits,
  CommissionPlanStatus,
  ErrorCode,
  type FieldError,
} from '@point/shared';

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

// P5.COM.05 – 07 — a new version, archive and restore (add-commission-plans design D4 · D8 · D-DAT-05).
// A new version is a new row and its tiers (nothing of the source changes, no tier is deleted); archive and
// restore only move `archived_at`. Each runs in the caller's transaction under the plan row lock.

export const PLAN_NEW_VERSION = 'commission.plan_new_version';
export const PLAN_ARCHIVE = 'commission.plan_archive';
export const PLAN_RESTORE = 'commission.plan_restore';

const VERSION_SUFFIX = ' v2';
const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

@Injectable()
export class CommissionPlanLifecycle {
  constructor(
    private readonly repository: CommissionPlansRepository,
    private readonly reads: CommissionPlanReads,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /**
   * A copy of the source: its names, description and tiers, each overridden by a member of the body; an
   * unsent `name_mm` is the source name followed by " v2" (and so is `name_en` when the source has one).
   */
  async newVersion(tx: Tx, id: string, body: CommissionPlanNewVersion): Promise<CommissionPlan> {
    assertNoZawgyi(body);
    const now = this.clock.now();
    const sent = body.tiers === undefined ? undefined : tierRows(body.tiers, now);
    const companyId = await this.company.id(tx);
    const source = isUuid(id) ? await this.repository.lockForShare(tx, companyId, id) : null;
    if (source === null) throw notFound();
    const nameMm = body.name_mm ?? `${source.name_mm}${VERSION_SUFFIX}`;
    if (await this.repository.nameTaken(tx, companyId, nameMm)) {
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    }
    const nameEn =
      body.name_en !== undefined
        ? blankToNull(body.name_en)
        : body.name_mm === undefined && source.name_en !== null
          ? `${source.name_en}${VERSION_SUFFIX}`
          : source.name_en;
    // The default names add " v2": past the column limit it is a 400, never a database error.
    const tooLong: FieldError[] = [
      { field: 'name_mm', text: nameMm },
      { field: 'name_en', text: nameEn },
    ]
      .filter(({ text }) => text !== null && text.length > CommissionLimits.NAME_MAX)
      .map(({ field }) => ({ field, code: 'too_big' }));
    if (tooLong.length > 0) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, { errors: tooLong });
    }
    const tiers: TierInsert[] =
      sent ??
      source.tiers.map((tier) => ({
        id: uuidV7(now.getTime()),
        tier_order: tier.tier_order,
        from_amount: tier.from_amount,
        to_amount: tier.to_amount,
        rate_percent: tier.rate_percent.toString(),
      }));
    let plan: PlanWithTiers;
    try {
      plan = await this.repository.insertWithTiers(
        tx,
        {
          id: uuidV7(now.getTime()),
          company_id: companyId,
          name_mm: nameMm,
          name_en: nameEn,
          description_mm: source.description_mm,
          status: CommissionPlanStatus.ACTIVE,
        },
        tiers,
        now,
      );
    } catch (error) {
      if (uniqueViolationIndex(error) === NAME_INDEX) {
        throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
      }
      throw error;
    }
    await this.audit.emit({
      action: PLAN_NEW_VERSION,
      entity_type: PLAN_ENTITY,
      entity_id: plan.id,
      branch_id: null,
      before: null,
      after: { ...planImage(plan), source_plan_id: source.id },
    });
    return this.present(tx, plan);
  }

  /**
   * `archived_at` = now, `status` kept. Refused while a row of the plan is open or future (409 `plan_in_use`
   * with the count); an archived plan answers 200 and writes nothing.
   */
  async archive(tx: Tx, id: string): Promise<CommissionPlan> {
    const plan = await this.locked(tx, id);
    if (plan.archived_at !== null) return this.unchanged(tx, plan);
    const use = await this.reads.useOfOne(tx, id);
    if (use.active_assignment_count > 0) {
      throw new ProblemException(ErrorCode.PLAN_IN_USE, 409, {
        context: { active_assignment_count: use.active_assignment_count },
      });
    }
    const now = this.clock.now();
    await this.repository.updateFields(tx, id, { archived_at: now }, now);
    await this.audit.emit({
      action: PLAN_ARCHIVE,
      entity_type: PLAN_ENTITY,
      entity_id: id,
      branch_id: null,
      before: { archived_at: null },
      after: { archived_at: now },
    });
    return this.reload(tx, id);
  }

  /** Clears `archived_at` only; 409 `already_exists` when a non-archived plan holds the name. */
  async restore(tx: Tx, id: string): Promise<CommissionPlan> {
    const plan = await this.locked(tx, id);
    if (plan.archived_at === null) return this.unchanged(tx, plan);
    const companyId = await this.company.id(tx);
    if (await this.repository.nameTaken(tx, companyId, plan.name_mm, id)) {
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    }
    const now = this.clock.now();
    try {
      await this.repository.updateFields(tx, id, { archived_at: null }, now);
    } catch (error) {
      if (uniqueViolationIndex(error) === NAME_INDEX) {
        throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
      }
      throw error;
    }
    await this.audit.emit({
      action: PLAN_RESTORE,
      entity_type: PLAN_ENTITY,
      entity_id: id,
      branch_id: null,
      before: { archived_at: plan.archived_at },
      after: { archived_at: null },
    });
    return this.reload(tx, id);
  }

  /** The plan under its row lock; 404 for an unknown id. */
  private async locked(tx: Tx, id: string): Promise<PlanWithTiers> {
    const companyId = await this.company.id(tx);
    const plan = isUuid(id) ? await this.repository.lockForUpdate(tx, companyId, id) : null;
    if (plan === null) throw notFound();
    return plan;
  }

  /** A repeat: 200 with the current plan and no audit row. */
  private async unchanged(tx: Tx, plan: PlanWithTiers): Promise<CommissionPlan> {
    this.audit.skip();
    return this.present(tx, plan);
  }

  private async reload(tx: Tx, id: string): Promise<CommissionPlan> {
    const plan = await this.repository.find(tx, await this.company.id(tx), id);
    if (plan === null) throw new Error('commission plan vanished inside its own transaction');
    return this.present(tx, plan);
  }

  private async present(tx: Tx, plan: PlanWithTiers): Promise<CommissionPlan> {
    const [dto] = await this.reads.present(tx, [plan]);
    if (dto === undefined) throw new Error('commission plan DTO missing');
    return dto;
  }
}
