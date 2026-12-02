import { Injectable } from '@nestjs/common';
import {
  type CommissionPlan,
  type CommissionPlanCreate,
  CommissionPlanStatus,
  ErrorCode,
  type FieldError,
  isZawgyi,
  type Mmk,
  moneyToWire,
  validateTiers,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { uniqueViolationIndex } from '../../../common/database/errors.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import {
  CommissionPlansRepository,
  type PlanWithTiers,
  type TierInsert,
} from '../repositories/commission-plans.repository.js';
import { CommissionPlanReads } from './commission-plan-reads.js';

// P5.COM.02 — create a plan (add-commission-plans design D4 · D8). Runs inside the caller's
// TransactionRunner.run; the audit row carries no branch (P5-RULE-19 · API-AUD-01).

export const PLAN_CREATE = 'commission.plan_create';
export const PLAN_ENTITY = 'commission_plans';
/** The name index of non-archived plans: a race on a name ends here (D8). */
export const NAME_INDEX = 'commission_plans_name_active';

/** Zawgyi text in a name or the description is 400 `zawgyi_text`, one `errors[]` item per member. */
export function assertNoZawgyi(body: {
  readonly name_mm?: string;
  readonly name_en?: string | null;
  readonly description_mm?: string | null;
}): void {
  const errors: FieldError[] = (['name_mm', 'name_en', 'description_mm'] as const)
    .filter((member) => {
      const text = body[member];
      return typeof text === 'string' && isZawgyi(text);
    })
    .map((field) => ({ field, code: ErrorCode.ZAWGYI_TEXT }));
  if (errors.length > 0) throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}

/** A blank optional text is stored as null. */
export const blankToNull = (text: string | null | undefined): string | null =>
  text === undefined || text === null || text.trim() === '' ? null : text;

/** The tiers of a request as rows (`tier_order` 1 to n); the rule check comes first (spec "Tier rules"). */
export function tierRows(tiers: CommissionPlanCreate['tiers'], now: Date): TierInsert[] {
  const broken = validateTiers(tiers);
  if (broken !== null) {
    throw new ProblemException(ErrorCode.TIERS_INVALID, 422, {
      context: { reason: broken.reason },
    });
  }
  return tiers.map((tier, index) => ({
    id: uuidV7(now.getTime()),
    tier_order: index + 1,
    from_amount: BigInt(tier.from_amount),
    to_amount: tier.to_amount === null ? null : BigInt(tier.to_amount),
    rate_percent: String(tier.rate_percent),
  }));
}

/** The audit image of a plan: the members and the tiers as plain JSON (money as numbers). */
export function planImage(plan: PlanWithTiers): Record<string, unknown> {
  return {
    name_mm: plan.name_mm,
    name_en: plan.name_en,
    description_mm: plan.description_mm,
    status: plan.status,
    tiers: plan.tiers.map((tier) => ({
      tier_order: tier.tier_order,
      from_amount: moneyToWire(tier.from_amount as Mmk),
      to_amount: tier.to_amount === null ? null : moneyToWire(tier.to_amount as Mmk),
      rate_percent: Number(tier.rate_percent.toString()),
    })),
  };
}

@Injectable()
export class CommissionPlanWrites {
  constructor(
    private readonly repository: CommissionPlansRepository,
    private readonly reads: CommissionPlanReads,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /**
   * An ACTIVE plan with its tiers: Zawgyi (400) then the tier rules (422 `tiers_invalid`) then the name
   * pre-check (409 `already_exists`; the unique index decides a race), the insert and the audit row.
   */
  async create(tx: Tx, body: CommissionPlanCreate): Promise<CommissionPlan> {
    assertNoZawgyi(body);
    const now = this.clock.now();
    const tiers = tierRows(body.tiers, now);
    const companyId = await this.company.id(tx);
    if (await this.repository.nameTaken(tx, companyId, body.name_mm)) {
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    }
    let plan: PlanWithTiers;
    try {
      plan = await this.repository.insertWithTiers(
        tx,
        {
          id: uuidV7(now.getTime()),
          company_id: companyId,
          name_mm: body.name_mm,
          name_en: blankToNull(body.name_en),
          description_mm: blankToNull(body.description_mm),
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
      action: PLAN_CREATE,
      entity_type: PLAN_ENTITY,
      entity_id: plan.id,
      branch_id: null,
      before: null,
      after: planImage(plan),
    });
    const [dto] = await this.reads.present(tx, [plan]);
    if (dto === undefined) throw new Error('commission plan DTO missing');
    return dto;
  }
}
