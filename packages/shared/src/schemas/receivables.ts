import { z } from 'zod';

import { EmployeeReceivableStatus, ReceivableKind } from '../constants/status.js';

import { listQuerySchema } from './list-query.js';
import {
  codeOf,
  repeated,
  userRefSchema,
  wireAmount,
  wireDate,
  wireDateTime,
  wirePositiveAmount,
} from './wire.js';

// add-receivables — advances and loans, P5.RCV.01 – 08 (API Part 5 §8 · OpenAPI Part 5 `Receivable`,
// `ReceivableCreate`, `ReceivableUpdate`, `RepaymentCreate`, `OutstandingItem`). Amounts are whole MMK
// as JSON integers (API-DATA-02 · CG-MONEY-02): `z.int()` is the safe-integer range, so 0 is
// `too_small`, 50000.5 and "50000" are `invalid_type`, 9007199254740992 is `too_big` (API-ERR-03).
// A blank or missing `reason` fails here (`too_small` / `invalid_type`); the controller answers it as
// 400 `reason_required` (spec "The issue body is validated").

export const ReceivableLimits = { REASON_MAX: 1000 } as const;

/** A reason or a note: trimmed, 1 – 1,000 characters. */
const reasonText = z.string().trim().min(1).max(ReceivableLimits.REASON_MAX);

/** A whole-MMK request amount from 1 up to the largest integer the JSON wire carries. */
const requestAmount = z.int().min(1);

const withInstalmentWithinPrincipal = (
  value: { principal_amount: unknown; installment_amount?: unknown },
  ctx: z.RefinementCtx,
) => {
  const { principal_amount: principal, installment_amount: instalment } = value;
  if (typeof principal === 'number' && typeof instalment === 'number' && instalment > principal) {
    ctx.addIssue({
      code: 'too_big',
      origin: 'number',
      maximum: principal,
      inclusive: true,
      input: instalment,
      path: ['installment_amount'],
    });
  }
};

/** P5.RCV.03 body: `1 ≤ installment_amount ≤ principal_amount` (the service checks it again). */
export const receivableCreateSchema = z
  .object({
    employee_id: z.uuid(),
    kind: codeOf(ReceivableKind),
    principal_amount: requestAmount,
    installment_amount: requestAmount.nullish(),
    repayment_start_date: wireDate.nullish(),
    reason: reasonText,
    issued_at: wireDateTime.nullish(),
  })
  .superRefine(withInstalmentWithinPrincipal);

/**
 * P5.RCV.04 body: `principal_amount`, `kind` and `employee_id` are never changed, so an unknown member
 * is refused (strict). `null` clears the instalment and the start date; `reason` cannot be null.
 */
export const receivableUpdateSchema = z.strictObject({
  installment_amount: requestAmount.nullable().optional(),
  repayment_start_date: wireDate.nullable().optional(),
  reason: reasonText.optional(),
  expected_updated_at: wireDateTime,
});

/** P5.RCV.05 body: `received_at` defaults to now (the service refuses a later time). */
export const repaymentCreateSchema = z.object({
  amount: requestAmount,
  received_at: wireDateTime.nullish(),
  note: z.string().max(ReceivableLimits.REASON_MAX).nullish(),
});

/** P5.RCV.06 body (`ReasonBody`): the reason lives in the audit row. */
export const receivableCancelSchema = z.object({ reason: reasonText });

/** P5.RCV.01 query: `status` repeatable, default ACTIVE; `kind` 1 or 2; `limit` 1 – 100. */
export const receivablesQuerySchema = listQuerySchema.extend({
  employee_id: z.uuid().optional(),
  kind: z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(ReceivableKind)).optional(),
  status: repeated(
    z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(EmployeeReceivableStatus)),
  ).default([EmployeeReceivableStatus.ACTIVE]),
});

// Responses (OpenAPI Part 5). The contract requires only the members of `Receivable.required`; the
// presenter always sends the rest, so they are required here too.

const employeeSchema = z.strictObject({
  id: z.uuid(),
  display_name: z.string(),
  employee_code: z.string().nullable().optional(),
});

/** One repayment row of the detail: `source` "payroll" (Mark paid) or "cash". */
export const receivableRepaymentSchema = z.strictObject({
  id: z.uuid(),
  amount: wirePositiveAmount,
  source: z.enum(['payroll', 'cash']),
  run_id: z.uuid().nullable().optional(),
  period_start: wireDate.nullable().optional(),
  received_at: wireDateTime.nullable().optional(),
  received_by: userRefSchema.nullable().optional(),
  note: z.string().nullable().optional(),
  created_at: wireDateTime,
});

/** `Receivable`: the balance is derived (`receivableBalance`), never stored. */
export const receivableSchema = z.strictObject({
  id: z.uuid(),
  employee: employeeSchema,
  kind: codeOf(ReceivableKind),
  principal_amount: wirePositiveAmount,
  installment_amount: wireAmount.nullable(),
  repayment_start_date: wireDate.nullable().optional(),
  issued_at: wireDateTime,
  issued_by: userRefSchema,
  cash_out_id: z.uuid().nullable().optional(),
  reason: z.string().nullable().optional(),
  status: codeOf(EmployeeReceivableStatus),
  settled_at: wireDateTime.nullable().optional(),
  repaid_amount: wireAmount,
  pending_deduction_amount: wireAmount,
  balance_amount: wireAmount,
  repayments: z.array(receivableRepaymentSchema),
  updated_at: wireDateTime,
});

/** `OutstandingItem` — P5.RCV.07, one row per employee. */
export const outstandingItemSchema = z.strictObject({
  employee: employeeSchema,
  employee_status: z.int(),
  advance_balance_amount: wireAmount,
  loan_balance_amount: wireAmount,
  pending_deduction_amount: wireAmount,
  commission_reversal_outstanding_amount: wireAmount,
  last_run_period_end: wireDate.nullable().optional(),
});

export type ReceivableCreate = z.infer<typeof receivableCreateSchema>;
export type ReceivableUpdate = z.infer<typeof receivableUpdateSchema>;
export type RepaymentCreate = z.infer<typeof repaymentCreateSchema>;
export type Receivable = z.infer<typeof receivableSchema>;
export type OutstandingItem = z.infer<typeof outstandingItemSchema>;
