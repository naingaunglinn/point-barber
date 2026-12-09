import { z } from 'zod';

import {
  PAYMENT_METHOD_CODE_PATTERN,
  PAYMENT_METHOD_NAME_MAX,
  PAYMENT_METHOD_ORDER_MAX,
  SORT_ORDER_MAX,
} from '../constants/payment-methods.js';
import {
  DiscountRequestStatus,
  DiscountType,
  LateEntryReason,
  LocationType,
  PaymentMethodKind,
  PaymentMethodStatus,
  ProxyReason,
  RefundKind,
  SaleAdjustmentType,
  SaleItemLineType,
  SaleStatus,
  VisitStatus,
} from '../constants/status.js';
import { toMmtIso } from '../time/mmt-iso.js';
import { listQuerySchema } from './list-query.js';
import {
  codeOf,
  employeeRefSchema,
  repeated,
  userRefSchema,
  wireAmount,
  wireDate,
  wireDateTime,
  wirePositiveAmount,
} from './wire.js';

// The visit, sale and payment DTOs of add-walkin-visit-checkout (tasks 2.2 – 2.4, 2.6), one per
// schema of point-sdd docs/api/openapi/part4-visits-sales-payments.yaml v1.2 (API-ERR-03). Response
// schemas are strict; their types end in `Dto` because amounts are wire integers here, while the
// client-side shapes of shapes.ts (ReceiptView, ReceiptLine) carry Mmk. The nested schemas a Sale
// holds (SaleDiscount, DiscountRequest, SaleAdjustment, CommissionEstimate) are written whole so the
// Sale equals its contract; in this change they are always null or empty.

export const paymentMethodRefSchema = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  kind: codeOf(PaymentMethodKind),
});

/** `SaleItem` — one sale line; prices are snapshots (P4-RULE-04 · D-SVC-08). */
export const saleItemSchema = z.strictObject({
  id: z.uuid(),
  sort_order: z.int(),
  line_type: codeOf(SaleItemLineType),
  service_id: z.uuid().nullable(),
  service_variant_id: z.uuid().nullable(),
  product_id: z.uuid().nullable(),
  booking_item_id: z.uuid().nullable(),
  performed_by: employeeRefSchema.nullable(),
  effective_performed_by: employeeRefSchema.nullable(),
  description_mm: z.string(),
  description_en: z.string().nullable(),
  quantity: z.int().min(1),
  list_price_amount: wireAmount,
  unit_price_amount: wireAmount,
  price_overridden: z.boolean(),
  price_override_reason: z.string().nullable(),
  price_override_by: userRefSchema.nullable(),
  line_discount_amount: wireAmount,
  line_total_amount: wireAmount,
  refunded_amount: wireAmount,
  added_reason: z.string().nullable(),
  removed_at: wireDateTime.nullable(),
  removed_by: userRefSchema.nullable(),
  removed_reason: z.string().nullable(),
});

/** `Payment` — `effective_*` after PAYMENT_METHOD / COLLECTED_BY adjustments (P4-RULE-15). */
export const paymentSchema = z.strictObject({
  id: z.uuid(),
  sale_id: z.uuid(),
  payment_method: paymentMethodRefSchema,
  effective_payment_method: paymentMethodRefSchema,
  amount: wirePositiveAmount,
  external_reference: z.string().nullable(),
  collected_by: employeeRefSchema,
  effective_collected_by: employeeRefSchema,
  received_at: wireDateTime,
  recorded_by: userRefSchema,
  requires_verification: z.boolean(),
  verified_at: wireDateTime.nullable(),
  verified_by: userRefSchema.nullable(),
  voided_at: wireDateTime.nullable(),
  voided_by: userRefSchema.nullable(),
  void_reason: z.string().nullable(),
  created_at: wireDateTime,
});

/** `PaymentMethod` — P4.PMT.01 (D-PAY-01 · D-PAY-02). */
export const paymentMethodSchema = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  kind: codeOf(PaymentMethodKind),
  is_cash: z.boolean(),
  requires_reference: z.boolean(),
  requires_verification: z.boolean(),
  reference_regex: z.string().nullable(),
  is_system: z.boolean(),
  sort_order: z.int(),
  status: codeOf(PaymentMethodStatus),
  archived_at: wireDateTime.nullable(),
  updated_at: wireDateTime,
});

// add-payment-methods-admin task 1.5 — the request schemas of P4.PMT.01 – 03 and 06 (API Part 4 §8 ·
// OpenAPI Part 4 `PaymentMethodCreate` / `PaymentMethodUpdate`). Request objects are plain z.object, so
// `code`, `kind`, `is_cash` of an update (never changed — P4-RULE-19) and `status` of a create are
// dropped (CG-API-03). A failed bound is the Zod issue name (API-ERR-03).

/** Blank after trimming is null, as the other masters store an empty optional text. */
const blankAsNull = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;

const methodNameMm = z.string().trim().min(1).max(PAYMENT_METHOD_NAME_MAX);
const methodNameEn = z
  .preprocess(blankAsNull, z.string().trim().max(PAYMENT_METHOD_NAME_MAX).nullable())
  .optional();
/**
 * Stored as sent (no trim) unless blank (null — recorded reading 6). No maximum here: the length, the
 * compile and the nested-quantifier tests are `ReferenceFormat.check`'s, so 201 characters answers
 * `invalid_regex` (design D5 · owner PM6).
 */
const methodReferenceRegex = z.preprocess(blankAsNull, z.string().nullable()).optional();

/**
 * `status` once or repeated, 0 or 1 only (`?status=` or a blank is a 400, never status 0): any other value
 * is one `invalid_value` issue at `status` itself, not at `status[n]` (as `customerListQuerySchema` does),
 * which the spec's "A status outside 0 and 1" scenario requires.
 */
const METHOD_STATUS_BY_TEXT: ReadonlyMap<string, number> = new Map([
  ['0', PaymentMethodStatus.INACTIVE],
  ['1', PaymentMethodStatus.ACTIVE],
]);
const methodStatusFilter = z
  .union([z.string(), z.array(z.string())])
  .transform((value, ctx) => {
    const codes: number[] = [];
    for (const text of typeof value === 'string' ? [value] : value) {
      const code = METHOD_STATUS_BY_TEXT.get(text);
      if (code === undefined) {
        ctx.issues.push({
          code: 'invalid_value',
          values: [...METHOD_STATUS_BY_TEXT.values()],
          input: value,
        });
        return z.NEVER;
      }
      codes.push(code);
    }
    return codes;
  })
  .default([PaymentMethodStatus.ACTIVE]);

/** P4.PMT.01 query: `status` repeatable, 0 or 1, default ACTIVE only; `include_archived` default false. */
export const paymentMethodListQuerySchema = z.object({
  status: methodStatusFilter,
  include_archived: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
});

/** P4.PMT.02 body: both flags false when not sent; `sort_order` absent = placed last (PM7). */
export const paymentMethodCreateSchema = z.object({
  code: z.string().regex(PAYMENT_METHOD_CODE_PATTERN),
  name_mm: methodNameMm,
  name_en: methodNameEn,
  kind: codeOf(PaymentMethodKind),
  requires_reference: z.boolean().default(false),
  requires_verification: z.boolean().default(false),
  reference_regex: methodReferenceRegex,
  sort_order: z.int().min(0).max(SORT_ORDER_MAX).optional(),
});

/**
 * P4.PMT.03 body: every member optional except `expected_updated_at` (API-IDEM-04); the system rows'
 * flags and CASH `status` are checked by the service (409 `system_row`), not here.
 */
export const paymentMethodUpdateSchema = z.object({
  name_mm: methodNameMm.optional(),
  name_en: methodNameEn,
  requires_reference: z.boolean().optional(),
  requires_verification: z.boolean().optional(),
  reference_regex: methodReferenceRegex,
  status: codeOf(PaymentMethodStatus).optional(),
  expected_updated_at: wireDateTime,
});

/** P4.PMT.06 body: the ids of every non-archived method in the new order (the service checks the set). */
export const paymentMethodOrderSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(PAYMENT_METHOD_ORDER_MAX),
});

/** `RefundSummary` — a refund of a sale, or the change of an over-transfer (D-PAY-05). */
export const refundSummarySchema = z.strictObject({
  id: z.uuid(),
  kind: codeOf(RefundKind),
  amount: wirePositiveAmount,
  refund_receipt_number: z.string(),
  refunded_at: wireDateTime,
  automatic_change: z.boolean(),
});

/** `SaleActions` — what the caller may do now (AD-PERM-02); the API still decides. */
export const saleActionsSchema = z.strictObject({
  edit_lines: z.boolean(),
  take_payment: z.boolean(),
  finish: z.boolean(),
  finish_needs_reason: z.boolean(),
  override_price: z.boolean(),
  mark_incomplete: z.boolean(),
  request_discount: z.boolean(),
  refund: z.boolean(),
  adjust: z.boolean(),
});

/** `Collector` — one choice of "Collected by" (P4.SAL.14 · D-VIS-06 · owner B3). */
export const collectorSchema = z.strictObject({
  employee_id: z.uuid(),
  display_name: z.string(),
  clocked_in: z.boolean(),
  is_default: z.boolean(),
});

/** P4.SAL.14 answer: the branch's active staff, people clocked in here first. */
export const collectorListSchema = z.strictObject({ items: z.array(collectorSchema) });

/**
 * `Warning` — e.g. `not_eligible`, `customer_restored`, `future_bookings`, `shift_kept_attendance`; never a
 * refusal. One schema for every part: `items` (the rows a warning names, e.g. Part 1's future bookings
 * or the records a warning is about) is optional (owner decisions 26/Nov/2026, point-sdd #40 — one
 * shared `Warning`; Part 4's copy gains it in the next consolidation).
 */
export const warningSchema = z.strictObject({
  code: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
  items: z.array(z.record(z.string(), z.unknown())).optional(),
});

/**
 * `params` of the price warnings of a START from a booking (`WarningCode` BOOKED_PRICE_KEPT and
 * PERFORMER_PRICE_LOWER — P4-RULE-05 · owner B4): the line it belongs to and the two amounts in whole MMK; `performer_amount`
 * is null when the performer's quote does not sell the item (owner, 26/Nov/2026, point-sdd #40 item 6).
 */
export const priceWarningParamsSchema = z.strictObject({
  sale_item_id: z.uuid(),
  booked_amount: wireAmount,
  performer_amount: wireAmount.nullable(),
});

/** `SaleDiscount` — the applied discount (a code or an approved request). */
export const saleDiscountSchema = z.strictObject({
  source: z.enum(['code', 'request']),
  discount_code_id: z.uuid().nullable(),
  code: z.string().nullable(),
  code_name_mm: z.string().nullable(),
  code_name_en: z.string().nullable(),
  discount_request_id: z.uuid().nullable(),
  // LS4 (owner 20/Nov/2026): a FINISHED sale shows the amount and the code text only, so these two are
  // null there; the OpenAPI copy still says non-null until API Part 4 v1.8 is on main (add-discount-codes 1.6).
  discount_type: codeOf(DiscountType).nullable(),
  discount_percent: z.int().min(1).max(100).nullable(),
  discount_value_amount: wireAmount.nullable(),
  eligible_amount: wireAmount,
  rounded_to_amount: z.int().nullable(),
});

/** `DiscountRequest` — P4.DRQ (D-PAY-04). */
export const discountRequestSchema = z.strictObject({
  id: z.uuid(),
  sale_id: z.uuid(),
  branch_id: z.uuid(),
  requested_by: userRefSchema,
  requested_at: wireDateTime,
  discount_type: codeOf(DiscountType),
  discount_percent: z.int().nullable(),
  discount_amount: wireAmount.nullable(),
  reason: z.string(),
  status: codeOf(DiscountRequestStatus),
  decided_by: userRefSchema.nullable(),
  decided_at: wireDateTime.nullable(),
  decision_note: z.string().nullable(),
  applied: z.boolean(),
  sale_summary: z.strictObject({
    performed_by: employeeRefSchema.nullable(),
    items_label_mm: z.string(),
    items_label_en: z.string().nullable(),
    subtotal_amount: wireAmount,
    eligible_amount: wireAmount,
    resulting_discount_amount: wireAmount,
    resulting_total_amount: wireAmount,
    sale_status: codeOf(SaleStatus),
  }),
  updated_at: wireDateTime,
});

/** `SaleAdjustment` — a correction of a FINISHED sale (F-P4-07). */
export const saleAdjustmentSchema = z.strictObject({
  id: z.uuid(),
  sale_id: z.uuid(),
  adjustment_type: codeOf(SaleAdjustmentType),
  payment_id: z.uuid().nullable(),
  sale_item_id: z.uuid().nullable(),
  new_payment_method: paymentMethodRefSchema.nullable(),
  new_employee: employeeRefSchema.nullable(),
  reason: z.string(),
  difference_sale_id: z.uuid().nullable(),
  adjusted_by: userRefSchema,
  adjusted_at: wireDateTime,
});

/** `CommissionEstimate` — Part 5 Commission.estimate (P4-RULE-20). */
export const commissionEstimateSchema = z.strictObject({
  estimate_amount: wireAmount,
  base_amount: wireAmount,
  month_to_date_base_amount: wireAmount,
  note: z.literal('final_at_month_end'),
});

/** `Sale` — the whole sale, the answer of every sale write (P4.SAL.02). */
export const saleSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  visit_id: z.uuid().nullable(),
  kind: z.enum(['service', 'product_only', 'difference']),
  status: codeOf(SaleStatus),
  customer: z.strictObject({ id: z.uuid(), name: z.string(), phone: z.string() }).nullable(),
  items: z.array(saleItemSchema),
  subtotal_amount: wireAmount,
  discount_amount: wireAmount,
  discount: saleDiscountSchema.nullable(),
  pending_discount_request: discountRequestSchema.nullable(),
  service_charge_rate: z.number().min(0).max(100),
  service_charge_amount: wireAmount,
  tax_rate: z.number().min(0).max(100),
  tax_amount: wireAmount,
  total_amount: wireAmount,
  paid_amount: wireAmount,
  remaining_amount: wireAmount,
  change_due_amount: wireAmount,
  payments: z.array(paymentSchema),
  receipt_number: z.string().nullable(),
  business_date: wireDate.nullable(),
  finished_at: wireDateTime.nullable(),
  finished_by: userRefSchema.nullable(),
  cancelled_at: wireDateTime.nullable(),
  refunds: z.array(refundSummarySchema),
  refunded_amount: wireAmount,
  adjustments: z.array(saleAdjustmentSchema),
  commission_estimate: commissionEstimateSchema.nullable(),
  difference_of: z
    .strictObject({ sale_id: z.uuid(), sale_item_id: z.uuid(), receipt_number: z.string() })
    .nullable(),
  actions: saleActionsSchema,
  warnings: z.array(warningSchema),
  created_at: wireDateTime,
  updated_at: wireDateTime,
});

/** `Visit` — with its `sale` (P4.VIS.02 – .06). */
export const visitSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  booking_id: z.uuid().nullable(),
  status: codeOf(VisitStatus),
  performed_by: employeeRefSchema,
  booked_employee: employeeRefSchema.nullable(),
  performer_change_reason: z.string().nullable(),
  proxy_reason: codeOf(ProxyReason).nullable(),
  started_by: userRefSchema,
  location_type: codeOf(LocationType),
  home_address: z.string().nullable(),
  started_at: wireDateTime,
  completed_at: wireDateTime.nullable(),
  completed_by: userRefSchema.nullable(),
  finished_at: wireDateTime.nullable(),
  incomplete_at: wireDateTime.nullable(),
  incomplete_by: userRefSchema.nullable(),
  incomplete_reason: z.string().nullable(),
  is_late_entry: z.boolean(),
  late_entry_reason: codeOf(LateEntryReason).nullable(),
  late_entry_note: z.string().nullable(),
  business_date: wireDate,
  recorded_at: wireDateTime,
  updated_at: wireDateTime,
  sale: saleSchema,
  warnings: z.array(warningSchema),
});

/** `ReceiptLine` — the English description, the Myanmar one as its fallback (AD-RCPT-01). */
export const receiptLineSchema = z.strictObject({
  description_en: z.string().nullable(),
  description_mm: z.string(),
  option: z.string().nullable(),
  performer: z.string().nullable(),
  quantity: z.int(),
  unit_price_amount: wireAmount,
  amount: wireAmount,
});

/** `ReceiptView` — P4.RCP.01 / .02 `format=json`, always English (D-PLT-03 · AD-RCPT-01). */
export const receiptViewSchema = z.strictObject({
  kind: z.enum(['sale', 'refund']),
  number: z.string(),
  original_number: z.string().nullable(),
  issued_at: wireDateTime,
  branch: z.strictObject({
    name: z.string(),
    address: z.string().nullable(),
    phone: z.string().nullable(),
    logo_url: z.string().nullable(),
  }),
  barbers: z.array(z.string()),
  customer_name: z.string().nullable(),
  customer_phone_masked: z.string().nullable(),
  lines: z.array(receiptLineSchema),
  subtotal_amount: wireAmount,
  discount_label: z.string().nullable(),
  discount_amount: wireAmount,
  service_charge_amount: wireAmount.nullable(),
  tax_amount: wireAmount.nullable(),
  total_amount: wireAmount,
  payments: z.array(
    z.strictObject({ method: z.string(), amount: wireAmount, reference: z.string().nullable() }),
  ),
  change_returned: z
    .strictObject({ amount: wireAmount, refund_receipt_number: z.string() })
    .nullable(),
  footer: z.strictObject({
    opening_hours: z.string().nullable(),
    thank_you: z.string().nullable(),
  }),
  pdf_attachment_id: z.uuid().nullable(),
  png_attachment_id: z.uuid().nullable(),
  rendered_at: wireDateTime.nullable(),
});

/** `RequestLookup` — P4.REQ.01: what an `Idempotency-Key` created (API-IDEM-02). */
export const requestLookupSchema = z.strictObject({
  client_request_id: z.uuid(),
  resource_type: z.enum(['visit', 'sale', 'payment', 'refund', 'stock_movement']),
  id: z.uuid(),
  sale_id: z.uuid().nullable(),
  visit_id: z.uuid().nullable(),
});

// Request schemas (task 2.6) — plain z.object, so unknown members are stripped, never refused
// (CG-API-03): a client-sent price or total has no effect (API-DATA-02). Only the members this
// change builds (design D12) and the late-entry members of add-late-entry (its design D1); the proxy,
// booking and product members come with their changes. A blank reason is the service's 400
// `reason_required` (API-DATA-11), not `validation`.

/** A free-text reason: at most 1,000 characters; blank or missing is checked by the service. */
const reasonText = z.string().max(1000);

/**
 * A late-entry time from paper (P4-RULE-13): any offset is accepted and normalised to Myanmar Time
 * (API-DATA-03). Whether it is required depends on the stored visit, so the service checks that.
 */
const enteredTime = wireDateTime.transform((value) => toMmtIso(value));

/** `LateEntry` — P4.VIS.03 (D-VIS-13): OTHER without a non-blank note is the service's 400. */
export const lateEntrySchema = z.object({
  reason: codeOf(LateEntryReason),
  note: reasonText.nullish(),
  started_at: enteredTime,
});

/**
 * The longest home address of a START, after trimming: 1,000 characters (owner SB3 — the limit Part 3 gives the same text
 * of a booking; OpenAPI Part 4 `StartVisitRequest.home_address` `maxLength`).
 */
export const HOME_ADDRESS_MAX_LENGTH = 1000;

/**
 * P4.VIS.03 START (walk-in or late entry): the location is the branch; the performer is the caller
 * unless `performed_by_employee_id` names a colleague, who then needs `proxy_reason` 1 or 2
 * (add-proxy-recording design D1). Whether the reason fits the performer needs the caller, so the
 * service checks that (400 `reason_required` / `validation`); a value other than 1, 2 or null fails here.
 */
export const startVisitRequestSchema = z
  .object({
    branch_id: z.uuid(),
    items: z.array(z.object({ service_id: z.uuid() })).optional(),
    late_entry: lateEntrySchema.nullish(),
    performed_by_employee_id: z.uuid().nullish(),
    proxy_reason: z
      .union([z.literal(ProxyReason.PHONE_UNAVAILABLE), z.literal(ProxyReason.OTHER)])
      .nullish(),
    // add-home-service-visits (design D7): a walk-in at the customer's home is `location_type` 2 with its address.
    location_type: z
      .union([z.literal(LocationType.BRANCH), z.literal(LocationType.HOME)])
      .optional(),
    home_address: z.string().trim().max(HOME_ADDRESS_MAX_LENGTH).nullish(),
  })
  .superRefine((body, ctx) => {
    // A shop START (1 or omitted) carries no address; an empty address at `location_type` 2 is the service's 422
    // `home_address_required`, not a schema error (P4-RULE-02 #7).
    if (
      body.location_type !== LocationType.HOME &&
      body.home_address !== undefined &&
      body.home_address !== null
    )
      ctx.addIssue({ code: 'custom', input: body.home_address, path: ['home_address'] });
  });

/** P4.VIS.05 COMPLETE: the completed time of a late entry; ignored on any other visit. */
export const completeRequestSchema = z.object({ completed_at: enteredTime.nullish() });

/** P4.SAL.04 add a line: one SERVICE line, priced by the server. */
export const saleItemCreateSchema = z.object({
  line_type: z.literal(SaleItemLineType.SERVICE),
  service_id: z.uuid(),
  // add-option-services — an OPTIONS service needs its variant (P4.SAL.04 · P2-RULE-05); a SIMPLE service ignores it.
  service_variant_id: z.uuid().nullish(),
  added_reason: reasonText.nullish(),
});

/**
 * The quantity of a product line, whole pieces 1 … 100,000 (owner PL11 = A, 17/Nov/2026: the bound Part 6
 * uses for hand-typed quantities; it keeps the SALE_OUT of FINISH inside the `integer` stock columns).
 */
export const PRODUCT_LINE_QUANTITY_MAX = 100_000;

const productQuantity = z.int().min(1).max(PRODUCT_LINE_QUANTITY_MAX);

/**
 * P4.SAL.04 add a line, line type 2 (add-product-lines design D5): priced by the server from the product
 * (no price member), `quantity` default 1. The members of the other line type are ignored (reading 4).
 */
export const productItemCreateSchema = z.object({
  line_type: z.literal(SaleItemLineType.PRODUCT),
  product_id: z.uuid(),
  quantity: productQuantity.default(1),
});

/**
 * P4.SAL.04 body of either line type — the controller takes this once `SaleLines.addProduct` exists
 * (add-product-lines A2); until then `saleItemCreateSchema` is the route's body.
 */
export const saleLineCreateSchema = z.discriminatedUnion('line_type', [
  saleItemCreateSchema,
  productItemCreateSchema,
]);

/**
 * P4.SAL.05 `PATCH /v1/sales/{id}/items/{item_id}`: exactly one member per request — `quantity` (a product
 * line, add-product-lines design D5) or `service_variant_id` (the option of a service line,
 * add-option-services design D2; `null` is 422 `variant_required`). An empty body, or both members, is a 400.
 */
export const saleItemUpdateSchema = z
  .object({ quantity: productQuantity.optional(), service_variant_id: z.uuid().nullish() })
  .refine((body) => (body.quantity === undefined) !== (body.service_variant_id === undefined), {
    message: 'send exactly one of quantity and service_variant_id',
  });

/**
 * P4.SAL.07 `POST /v1/sales/{id}/items/{item_id}/price` (add-price-override design D3): the charged price of one
 * line — whole MMK, 0 or more, no maximum but the wire's safe integer (API-DATA-02) — and the reason. The reason is
 * trimmed here; whether it is required depends on the line (a price equal to the list price resets the override
 * and needs none), so a missing or all-space reason is the service's 400 `reason_required` (API-DATA-11).
 */
export const priceOverrideRequestSchema = z.object({
  unit_price_amount: wireAmount,
  reason: z.string().trim().max(1000).nullish(),
});

/** P4.SAL.03 one product of a product-only sale. */
export const productSaleItemSchema = z.object({
  product_id: z.uuid(),
  quantity: productQuantity.default(1),
});

/**
 * P4.SAL.03 create a product-only sale: no `items` limit (the OpenAPI schema has no `maxItems` — design
 * D6, reading 9), and `items` may be absent or empty — the lines are added afterwards.
 */
export const productSaleCreateSchema = z.object({
  branch_id: z.uuid(),
  items: z.array(productSaleItemSchema).optional(),
});

/**
 * P4.SAL.11 cancel an OPEN visit-less sale (PL1 = A): the reason is trimmed and at most 1,000 characters;
 * blank is the service's 400 `reason_required`, as for a line removal.
 */
export const saleCancelSchema = z.object({ reason: z.string().trim().max(1000) });

/** `ReasonBody` — line removal, payment void, INCOMPLETE. */
export const reasonBodySchema = z.object({ reason: reasonText.nullish() });

/** P4.PAY.02 add a payment: whole MMK ≥ 1 (D-PLT-04). */
export const paymentCreateSchema = z.object({
  payment_method_id: z.uuid(),
  amount: wirePositiveAmount,
  // Trimmed before any check (payments spec), so a pasted reference with a trailing space fits.
  external_reference: z.string().trim().max(100).nullish(),
  collected_by_employee_id: z.uuid().nullish(),
  received_at: enteredTime.nullish(),
});

/** P4.PAY.04 change the collector of a payment: the new collector is required (API-ERR-03). */
export const paymentCollectorChangeSchema = z.object({ collected_by_employee_id: z.uuid() });

/** P4.SAL.10 FINISH: the total on the Finish button, the customer or Skip, the override reason. */
export const finishRequestSchema = z.object({
  expected_total_amount: wireAmount,
  customer: z.object({ phone: z.string().max(50), name: z.string().max(255).nullish() }).nullish(),
  override_reason: reasonText.nullish(),
  finished_at: enteredTime.nullish(),
});

/**
 * P4.VIS.02 query: `status` repeatable, `date` a business date. With neither, the service answers the
 * default — the open visits (1, 2) of any date plus today's FINISHED and INCOMPLETE ones.
 */
export const myVisitsQuerySchema = z.object({
  // Digits only: `?status=` or a blank is a 400, never status 0 (INCOMPLETE).
  status: repeated(
    z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(VisitStatus)),
  ).optional(),
  date: wireDate.optional(),
});

const visitListFlag = z.stringbool({ truthy: ['true'], falsy: ['false'] }).optional();
const digitsCode = <T extends Record<string, number>>(set: T) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(set));

/**
 * P4.VIS.01 query (add-visit-manager-override D2): every filter optional and AND-ed; `from` / `to` are
 * business dates that default to today in the service (they need the clock), so only a `from` after
 * a sent `to` is refused here — on `to`. `q` is trimmed and at most 255; `sort` is one of the two.
 */
export const visitListQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
    performed_by_employee_id: z.uuid().optional(),
    status: repeated(digitsCode(VisitStatus)).optional(),
    is_late_entry: visitListFlag,
    proxy: visitListFlag,
    location_type: digitsCode(LocationType).optional(),
    booking_id: z.uuid().optional(),
    awaiting_payment: visitListFlag,
    q: z.string().trim().max(255).optional(),
    sort: z.enum(['-started_at', 'started_at']).default('-started_at'),
  })
  .superRefine((query, ctx) => {
    if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: '`to` is before `from`' });
    }
  });

/**
 * `VisitListItem` — one row of the visits list (P4.VIS.01): the visit, its people and its sale's total
 * and receipt number; no payment, discount, commission or refund member.
 */
export const visitListItemSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  business_date: wireDate,
  status: codeOf(VisitStatus),
  performed_by: employeeRefSchema,
  started_by: userRefSchema,
  booking_id: z.uuid().nullable(),
  customer_name: z.string().nullable(),
  services_label_mm: z.string().nullable(),
  services_label_en: z.string().nullable(),
  started_at: wireDateTime,
  completed_at: wireDateTime.nullable(),
  finished_at: wireDateTime.nullable(),
  sale_id: z.uuid(),
  sale_status: codeOf(SaleStatus),
  total_amount: wireAmount,
  receipt_number: z.string().nullable(),
  is_late_entry: z.boolean(),
  proxy_reason: codeOf(ProxyReason).nullable(),
  location_type: codeOf(LocationType),
});

/** P4.VIS.01 answer — `{ items, next_cursor, total }` (API-DATA-08); `total` counts every match. */
export const visitListPageSchema = z.strictObject({
  items: z.array(visitListItemSchema),
  next_cursor: z.string().nullable(),
  total: z.int().min(0),
});

/** P4.RCP.01 / .02 query: `format` default `json`; `width` default = the branch setting. */
export const receiptQuerySchema = z.object({
  format: z.enum(['json', 'pdf', 'png']).default('json'),
  width: z.coerce
    .number()
    .pipe(z.literal([58, 80]))
    .optional(),
});

export type CommissionEstimate = z.infer<typeof commissionEstimateSchema>;
export type SaleItemDto = z.infer<typeof saleItemSchema>;
export type PaymentDto = z.infer<typeof paymentSchema>;
export type PaymentMethodDto = z.infer<typeof paymentMethodSchema>;
export type PaymentMethodCreate = z.infer<typeof paymentMethodCreateSchema>;
export type PaymentMethodUpdate = z.infer<typeof paymentMethodUpdateSchema>;
export type PaymentMethodOrder = z.infer<typeof paymentMethodOrderSchema>;
export type PaymentMethodListQuery = z.infer<typeof paymentMethodListQuerySchema>;
export type RefundSummaryDto = z.infer<typeof refundSummarySchema>;
export type SaleActionsDto = z.infer<typeof saleActionsSchema>;
export type WarningDto = z.infer<typeof warningSchema>;
export type SaleDto = z.infer<typeof saleSchema>;
export type VisitDto = z.infer<typeof visitSchema>;
export type ReceiptLineDto = z.infer<typeof receiptLineSchema>;
export type ReceiptViewDto = z.infer<typeof receiptViewSchema>;
export type RequestLookupDto = z.infer<typeof requestLookupSchema>;
export type LateEntry = z.infer<typeof lateEntrySchema>;
export type StartVisitRequest = z.infer<typeof startVisitRequestSchema>;
export type CompleteRequest = z.infer<typeof completeRequestSchema>;
export type SaleItemCreate = z.infer<typeof saleItemCreateSchema>;
export type ProductItemCreate = z.infer<typeof productItemCreateSchema>;
export type SaleLineCreate = z.infer<typeof saleLineCreateSchema>;
export type SaleItemUpdate = z.infer<typeof saleItemUpdateSchema>;
export type ProductSaleCreate = z.infer<typeof productSaleCreateSchema>;
export type SaleCancel = z.infer<typeof saleCancelSchema>;
export type ReasonBody = z.infer<typeof reasonBodySchema>;
export type PriceOverrideRequest = z.infer<typeof priceOverrideRequestSchema>;
export type PaymentCreate = z.infer<typeof paymentCreateSchema>;
export type PaymentCollectorChange = z.infer<typeof paymentCollectorChangeSchema>;
export type CollectorDto = z.infer<typeof collectorSchema>;
export type CollectorList = z.infer<typeof collectorListSchema>;
export type FinishRequest = z.infer<typeof finishRequestSchema>;
export type MyVisitsQuery = z.infer<typeof myVisitsQuerySchema>;
export type VisitListQuery = z.infer<typeof visitListQuerySchema>;
export type VisitListItem = z.infer<typeof visitListItemSchema>;
export type VisitListPage = z.infer<typeof visitListPageSchema>;
export type ReceiptQuery = z.infer<typeof receiptQuerySchema>;
