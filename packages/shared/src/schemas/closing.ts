import { z } from 'zod';

import { DailyClosingStatus, RefundKind } from '../constants/status.js';

import { warningSchema } from './sales.js';
import {
  codeOf,
  employeeRefSchema,
  userRefSchema,
  wireAmount,
  wireDate,
  wireDateTime,
} from './wire.js';

// add-daily-closing — the closing DTOs of API Part 7 §14 · OpenAPI Part 7. Money is whole MMK as JSON
// integers (D-PLT-04). Only the members the contract requires are required; the others are optional.

/** The state of a counted difference against the tolerance (P7-RULE-04 · API Part 7 §14). */
export const DIFFERENCE_STATES = ['balanced', 'within_tolerance', 'beyond_tolerance'] as const;
export type DifferenceState = (typeof DIFFERENCE_STATES)[number];

export const ClosingLimits = { REASON_MAX: 1000, NOTES_MAX: 2000 } as const;

/** A reason as sent: it may be blank — "empty or only spaces counts as missing" is the rule's (P7-RULE-06 #6). */
const reasonField = z.string().max(ClosingLimits.REASON_MAX).nullish();

/** P7.CLS.03 body (`ClosingDraft`): a draft runs no business check, so only the shapes are checked. */
export const closingDraftSchema = z.object({
  opening_cash_amount: wireAmount,
  opening_difference_reason: reasonField,
  counted_cash_amount: wireAmount.nullish(),
  cash_difference_reason: reasonField,
  unverified_reason: reasonField,
  notes: z.string().max(ClosingLimits.NOTES_MAX).nullish(),
  expected_updated_at: wireDateTime.nullish(),
});

/**
 * P7.CLS.04 body (`ClosingClose`): the draft fields with `counted_cash_amount` required (a missing one
 * is 400 `validation`), and the two figures the closer saw — a difference is 409 `closing_changed`.
 * `expected_cash_amount` may be negative (cash outs above the drawer — spec "Cash outs above the drawer").
 */
export const closingCloseSchema = closingDraftSchema.extend({
  counted_cash_amount: wireAmount,
  expected_cash_amount: z.int(),
  unverified_payment_count: z.int().min(0),
});

const nullableUserRef = userRefSchema.nullable().optional();

/** `VerificationItem` — one KBZPay-type payment of the date (P7-RULE-08 · AD-CLS-04). */
export const verificationItemSchema = z.strictObject({
  payment_id: z.uuid(),
  sale_id: z.uuid(),
  receipt_number: z.string().nullable().optional(),
  received_at: wireDateTime,
  amount: wireAmount,
  external_reference: z.string().nullable().optional(),
  payment_method: z.strictObject({
    id: z.uuid().optional(),
    code: z.string(),
    name_mm: z.string(),
    name_en: z.string().nullable().optional(),
    is_cash: z.boolean(),
    requires_verification: z.boolean().optional(),
  }),
  collected_by: employeeRefSchema,
  verified_at: wireDateTime.nullable(),
  verified_by: nullableUserRef,
  verified_after_close: z.boolean(),
});

/** `OpenSale` — a sale that blocks the close (P7-RULE-06 #4). */
export const openSaleSchema = z.strictObject({
  sale_id: z.uuid(),
  visit_id: z.uuid().nullable().optional(),
  performer: employeeRefSchema.nullable().optional(),
  started_at: wireDateTime.nullable().optional(),
  is_late_entry: z.boolean(),
  total_amount: wireAmount,
  paid_amount: wireAmount,
});

/** `CashRefundLine` — one cash refund of the day in the movements (RF-2: a non-cash refund is in none). */
export const cashRefundLineSchema = z.strictObject({
  refund_id: z.uuid(),
  refund_receipt_number: z.string(),
  kind: z.literal([RefundKind.SALE_REFUND, RefundKind.OVERPAYMENT_RETURN]),
  amount: wireAmount,
  refunded_at: wireDateTime,
});

/** STUB for `CashOutListItem` / `CashReturn` (#67) and `ManualIncomeListItem` (#70), not on `main` (task 1.1). */
export const closingMovementLineSchema = z.record(z.string(), z.unknown());

/** `DailyClosing` — the live preview or the stored snapshot (P7.CLS.02 – 05). */
export const dailyClosingSchema = z.strictObject({
  branch_id: z.uuid(),
  business_date: wireDate,
  exists: z.boolean(),
  status: codeOf(DailyClosingStatus),
  source: z.enum(['live', 'snapshot']),
  needs_closing: z.boolean(),
  opening: z.strictObject({
    opening_cash_amount: wireAmount,
    prefill_amount: wireAmount,
    previous_closing: z
      .strictObject({ business_date: wireDate, counted_cash_amount: wireAmount })
      .nullable(),
    matches_previous: z.boolean().nullable(),
    opening_difference_reason: z.string().nullable(),
  }),
  components: z.strictObject({
    cash_sales_amount: wireAmount,
    cash_sales_count: z.int(),
    cash_refunds_amount: wireAmount,
    cash_outs_amount: wireAmount,
    cash_returns_amount: wireAmount,
    cash_manual_incomes_amount: wireAmount,
  }),
  expected_cash_amount: z.int(),
  counted_cash_amount: wireAmount.nullable(),
  cash_difference_amount: z.int().nullable(),
  cash_difference_reason: z.string().nullable().optional(),
  tolerance_amount: wireAmount,
  difference_state: z.enum(DIFFERENCE_STATES).nullable(),
  noncash: z.strictObject({
    expected_amount: wireAmount,
    verified_amount: wireAmount,
    unverified_payment_count: z.int(),
    verified_after_close_count: z.int(),
    unverified_now_count: z.int(),
    items: z.array(verificationItemSchema),
  }),
  unverified_reason: z.string().nullable().optional(),
  movements: z.strictObject({
    cash_outs: z.array(closingMovementLineSchema),
    cash_returns: z.array(closingMovementLineSchema),
    cash_incomes: z.array(closingMovementLineSchema),
    cash_refunds: z.array(cashRefundLineSchema),
  }),
  checks: z.strictObject({
    open_sales: z.array(openSaleSchema),
    previous_open_dates: z.array(wireDate),
    pending_discount_requests: z.int(),
    pending_cash_incomes: z.int(),
  }),
  notes: z.string().nullable().optional(),
  closed_at: wireDateTime.nullable().optional(),
  closed_by: nullableUserRef,
  reopen_count: z.int(),
  last_reopened_at: wireDateTime.nullable().optional(),
  last_reopened_by: nullableUserRef,
  last_reopen_reason: z.string().nullable().optional(),
  actions: z.strictObject({
    can_save: z.boolean(),
    can_close: z.boolean(),
    can_reopen: z.boolean(),
    can_verify: z.boolean(),
  }),
  warnings: z.array(warningSchema),
  updated_at: wireDateTime.nullable().optional(),
});

/** `ClosingListItem` — one row of the company view; a virtual row has `exists: false` (P7.CLS.01). */
export const closingListItemSchema = z.strictObject({
  branch_id: z.uuid(),
  business_date: wireDate,
  exists: z.boolean(),
  status: codeOf(DailyClosingStatus),
  needs_closing: z.boolean(),
  expected_cash_amount: z.int().nullable().optional(),
  counted_cash_amount: wireAmount.nullable().optional(),
  cash_difference_amount: z.int().nullable().optional(),
  beyond_tolerance: z.boolean().nullable().optional(),
  noncash_expected_amount: wireAmount.nullable().optional(),
  noncash_verified_amount: wireAmount.nullable().optional(),
  unverified_payment_count: z.int().nullable().optional(),
  reopen_count: z.int(),
  closed_at: wireDateTime.nullable().optional(),
  closed_by: nullableUserRef,
});

export type ClosingDraft = z.infer<typeof closingDraftSchema>;
export type ClosingClose = z.infer<typeof closingCloseSchema>;
export type VerificationItem = z.infer<typeof verificationItemSchema>;
export type OpenSale = z.infer<typeof openSaleSchema>;
export type DailyClosing = z.infer<typeof dailyClosingSchema>;
export type ClosingListItem = z.infer<typeof closingListItemSchema>;
