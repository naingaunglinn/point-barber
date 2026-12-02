import {
  type SaleAdjustmentCreate,
  DIFFERENCE_LINK_TOKEN,
  ErrorCode,
  FieldIssueCode,
  SaleAdjustmentType,
  SaleItemLineType,
  normalizeDigits,
} from '@point/shared';

import type { ProblemOptions } from '../../../common/http/problem.exception.js';
import type { EffectiveSaleFigures } from '../effective/effective-sale.js';

// The pure rules of an adjustment (design D4 · CG-TEST-02): no I/O, no clock, no money. The service
// reads the facts under the sale lock and asks `plan` what to do — nothing (the effective value is
// already the requested one), one ledger row, or a refusal. The members of each type are checked by
// the request schema; here the targets, the natural-key replay, the reference rule and the forged
// difference-sale link. A ledger row never carries an amount (P4-RULE-15).

/** The facts of the world the rules need, read by the service after the sale lock. */
export interface PlanFacts {
  /** The latest type 9 row of the sale (any author), for the double-submit guard. */
  readonly latest_note: { readonly reason: string; readonly adjusted_by_user_id: string } | null;
  /** Types 2 and 3: the new employee passes the assignment check of the sale's branch and date. */
  readonly new_employee_assigned: boolean;
  /** Type 1: the method named by `new_payment_method_id`; null when none exists. */
  readonly new_method: { readonly id: string; readonly requires_reference: boolean } | null;
}

export interface PlannedRow {
  readonly adjustment_type: SaleAdjustmentType;
  readonly payment_id: string | null;
  readonly sale_item_id: string | null;
  readonly new_payment_method_id: string | null;
  readonly new_employee_id: string | null;
  readonly reason: string;
}

export type Plan =
  | { readonly kind: 'replay' }
  | {
      readonly kind: 'row';
      readonly row: PlannedRow;
      /** Type 1: the reference the payment holds afterwards (null for a method without one). */
      readonly reference?: string | null;
    }
  | {
      readonly kind: 'refuse';
      readonly code: ErrorCode;
      readonly status: number;
      readonly options?: ProblemOptions;
    };

const refuse = (code: ErrorCode, status: number, options?: ProblemOptions): Plan => ({
  kind: 'refuse',
  code,
  status,
  ...(options === undefined ? {} : { options }),
});
const targetInvalid = (): Plan => refuse(ErrorCode.ADJUSTMENT_TARGET_INVALID, 422);

export interface PlanInput {
  readonly body: SaleAdjustmentCreate;
  /** The trimmed, non-blank reason. */
  readonly reason: string;
  readonly actor_user_id: string;
  readonly effective: EffectiveSaleFigures;
  readonly facts: PlanFacts;
}

const NONE = {
  payment_id: null,
  sale_item_id: null,
  new_payment_method_id: null,
  new_employee_id: null,
} as const;

export const AdjustmentRules = {
  plan({ body, reason, actor_user_id, effective, facts }: PlanInput): Plan {
    switch (body.adjustment_type) {
      case SaleAdjustmentType.PAYMENT_METHOD:
        return planMethod(body, reason, effective, facts);
      case SaleAdjustmentType.PERFORMER:
        return planPerformer(body, reason, effective, facts);
      case SaleAdjustmentType.COLLECTED_BY:
        return planCollector(body, reason, effective, facts);
      default:
        return planNote(reason, actor_user_id, facts);
    }
  },
};

function planMethod(
  body: SaleAdjustmentCreate,
  reason: string,
  effective: EffectiveSaleFigures,
  facts: PlanFacts,
): Plan {
  const payment = effective.payments.find((entry) => entry.id === body.payment_id);
  if (payment === undefined || payment.voided_at !== null) return targetInvalid();
  const method = facts.new_method;
  if (method === null) {
    return refuse(ErrorCode.VALIDATION, 400, {
      errors: [{ field: 'new_payment_method_id', code: FieldIssueCode.INVALID_VALUE }],
    });
  }
  // The same effective method: nothing is written and a sent reference is ignored (P4.PAY.07 is the
  // way to correct it).
  if (payment.effective_method.id === method.id) return { kind: 'replay' };
  const sent = (body.external_reference ?? '').trim();
  if (!method.requires_reference)
    return { kind: 'row', row: methodRow(body, reason), reference: null };
  if (sent === '') return refuse(ErrorCode.REFERENCE_REQUIRED, 422);
  return { kind: 'row', row: methodRow(body, reason), reference: normalizeDigits(sent).trim() };
}

const methodRow = (body: SaleAdjustmentCreate, reason: string): PlannedRow => ({
  ...NONE,
  adjustment_type: SaleAdjustmentType.PAYMENT_METHOD,
  payment_id: body.payment_id ?? null,
  new_payment_method_id: body.new_payment_method_id ?? null,
  reason,
});

function planPerformer(
  body: SaleAdjustmentCreate,
  reason: string,
  effective: EffectiveSaleFigures,
  facts: PlanFacts,
): Plan {
  const item = effective.items.find((entry) => entry.id === body.sale_item_id);
  if (item === undefined || item.removed_at !== null || item.line_type !== SaleItemLineType.SERVICE)
    return targetInvalid();
  if (item.effective_performed_by_employee_id === body.new_employee_id) return { kind: 'replay' };
  if (!facts.new_employee_assigned) return refuse(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);
  return {
    kind: 'row',
    row: {
      ...NONE,
      adjustment_type: SaleAdjustmentType.PERFORMER,
      sale_item_id: item.id,
      new_employee_id: body.new_employee_id ?? null,
      reason,
    },
  };
}

function planCollector(
  body: SaleAdjustmentCreate,
  reason: string,
  effective: EffectiveSaleFigures,
  facts: PlanFacts,
): Plan {
  const payment = effective.payments.find((entry) => entry.id === body.payment_id);
  if (payment === undefined || payment.voided_at !== null) return targetInvalid();
  if (payment.effective_collected_by_employee_id === body.new_employee_id)
    return { kind: 'replay' };
  if (!facts.new_employee_assigned) return refuse(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);
  return {
    kind: 'row',
    row: {
      ...NONE,
      adjustment_type: SaleAdjustmentType.COLLECTED_BY,
      payment_id: payment.id,
      new_employee_id: body.new_employee_id ?? null,
      reason,
    },
  };
}

function planNote(reason: string, actorUserId: string, facts: PlanFacts): Plan {
  // The link of a difference sale is written only by P4.SAL.13 (P4-RULE-12 · recorded reading 4).
  if (reason.startsWith(DIFFERENCE_LINK_TOKEN)) {
    return refuse(ErrorCode.VALIDATION, 400, {
      errors: [{ field: 'reason', code: FieldIssueCode.INVALID_VALUE }],
    });
  }
  const latest = facts.latest_note;
  if (
    latest !== null &&
    latest.adjusted_by_user_id === actorUserId &&
    latest.reason.trim() === reason
  )
    return { kind: 'replay' };
  return {
    kind: 'row',
    row: { ...NONE, adjustment_type: SaleAdjustmentType.OTHER, reason },
  };
}
