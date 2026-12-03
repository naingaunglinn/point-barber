import { z } from 'zod';

import { ErrorCode, FieldIssueCode } from '../constants/error-codes.js';
import { ReceiverType, StockTransferStatus } from '../constants/status.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import { listQuerySchema } from './list-query.js';
import { warningSchema } from './sales.js';
import { productRefSchema } from './stock.js';
import { codeOf, repeated, userRefSchema, wireDate, wireDateTime } from './wire.js';

// add-stock-transfers — the nine transfer endpoints' shapes (API Part 6 v1.2 §14 · OpenAPI Part 6
// `TransferCreate` / `TransferUpdate` / `TransferItemsReplace` / `TransferReceive` / `StockTransfer` /
// `TransferListItem` · design D4 · D5 · D13 · task 1.4). A failed bound is the Zod issue name (API-ERR-03);
// request schemas are plain z.object, so an unknown member is stripped (CG-API-03). Zawgyi in a note or a reason
// is a service check (400 `zawgyi_text`), not a schema one; so is a blank cancel reason (400 `reason_required`).

/** The bounds of Part 6 §14 and the DB columns. */
export const TransferLimits = {
  /** `quantity_sent` / `quantity_received`: whole pieces (D-STK-01), 1 – 100,000 sent, 0 – 100,000 received. */
  QUANTITY_MAX: 100_000,
  NOTES_MAX: 2_000,
  DIFFERENCE_REASON_MAX: 500,
  CANCEL_REASON_MAX: 1_000,
  /** P6.TRF.02 returns at most this many transfers and no cursor (TR3 ★). */
  MY_TRANSFERS_MAX: 200,
} as const;

export const TRANSFER_FLAGS = ['short', 'over', 'in_transit'] as const;
export type TransferFlag = (typeof TRANSFER_FLAGS)[number];

export const TRANSFER_DIRECTIONS = ['in', 'out', 'any'] as const;
export type TransferDirection = (typeof TRANSFER_DIRECTIONS)[number];

/** A free text: trimmed, at most `max` characters, blank stored as null (D-DB-04). */
const text = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max).nullable(),
  );

const quantitySent = z.int().min(1).max(TransferLimits.QUANTITY_MAX);
const quantityReceived = z.int().min(0).max(TransferLimits.QUANTITY_MAX);
const receiverType = codeOf(ReceiverType);

/** `receiver_employee_id` on a body: the issue at that member (400 `validation` — D4). */
function receiverIssue(input: unknown): z.core.$ZodRawIssue {
  return {
    code: 'custom',
    message: `${CATALOGUE_CODE_PREFIX}${FieldIssueCode.INVALID_VALUE}`,
    path: ['receiver_employee_id'],
    input,
  };
}

// ———— requests ————

/** One line of a create / replace body; `id` names an existing draft line of a replace (D5). */
export const transferItemInputSchema = z.object({
  id: z.uuid().nullable().optional(),
  product_id: z.uuid(),
  quantity_sent: quantitySent,
});
export type TransferItemInput = z.infer<typeof transferItemInputSchema>;

/** P6.TRF.03 body: ≥ 1 line; type 1 needs `receiver_employee_id`, type 2 carries none. */
export const transferCreateSchema = z
  .object({
    from_branch_id: z.uuid(),
    to_branch_id: z.uuid(),
    receiver_type: receiverType,
    receiver_employee_id: z.uuid().nullable().optional(),
    notes: text(TransferLimits.NOTES_MAX).optional(),
    items: z.array(transferItemInputSchema).min(1),
  })
  .check((ctx) => {
    const { receiver_type, receiver_employee_id } = ctx.value;
    const named = typeof receiver_employee_id === 'string';
    if (
      (receiver_type === ReceiverType.EMPLOYEE && !named) ||
      (receiver_type === ReceiverType.BRANCH_STAFF && named)
    ) {
      ctx.issues.push(receiverIssue(receiver_employee_id));
    }
  });
export type TransferCreate = z.infer<typeof transferCreateSchema>;

/** P6.TRF.05 body: the four header members are optional; `expected_updated_at` is required (API-IDEM-04). */
export const transferUpdateSchema = z
  .object({
    to_branch_id: z.uuid().optional(),
    receiver_type: receiverType.optional(),
    receiver_employee_id: z.uuid().nullable().optional(),
    notes: text(TransferLimits.NOTES_MAX).optional(),
    expected_updated_at: wireDateTime,
  })
  .check((ctx) => {
    // Type 2 with a name is wrong at once; type 1 without one is judged on the merged row (service, D4).
    const { receiver_type, receiver_employee_id } = ctx.value;
    if (receiver_type === ReceiverType.BRANCH_STAFF && typeof receiver_employee_id === 'string') {
      ctx.issues.push(receiverIssue(receiver_employee_id));
    }
  });
export type TransferUpdate = z.infer<typeof transferUpdateSchema>;

/** P6.TRF.06 body. */
export const transferItemsReplaceSchema = z.object({
  items: z.array(transferItemInputSchema).min(1),
  expected_updated_at: wireDateTime,
});
export type TransferItemsReplace = z.infer<typeof transferItemsReplaceSchema>;

/** P6.TRF.07 body. */
export const transferSendSchema = z.object({ expected_updated_at: wireDateTime });
export type TransferSend = z.infer<typeof transferSendSchema>;

/** P6.TRF.08 body: every line once; a reason is required when the quantity differs (service, 400 `reason_required`). */
export const transferReceiveSchema = z.object({
  items: z
    .array(
      z.object({
        item_id: z.uuid(),
        quantity_received: quantityReceived,
        difference_reason: text(TransferLimits.DIFFERENCE_REASON_MAX).optional(),
      }),
    )
    .min(1),
});
export type TransferReceive = z.infer<typeof transferReceiveSchema>;

/** P6.TRF.09 body: the reason is trimmed; a blank one is the service's 400 `reason_required`. */
export const transferCancelSchema = z.object({
  reason: z.string().trim().max(TransferLimits.CANCEL_REASON_MAX),
});
export type TransferCancel = z.infer<typeof transferCancelSchema>;

const statuses = repeated(
  z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(StockTransferStatus)),
);

/** P6.TRF.01 query: `status` default (service) 1, 2, 3; `direction` default any; `limit` 1 – 100, default 25. */
export const transferListQuerySchema = listQuerySchema
  .extend({
    status: statuses.optional(),
    branch_id: z.uuid().optional(),
    direction: z.enum(TRANSFER_DIRECTIONS).default('any'),
    from: wireDate.optional(),
    to: wireDate.optional(),
    flag: z.enum(TRANSFER_FLAGS).optional(),
  })
  .check((ctx) => {
    const { from, to } = ctx.value;
    if (from !== undefined && to !== undefined && to < from) {
      ctx.issues.push({
        code: 'custom',
        message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.END_BEFORE_START}`,
        path: ['to'],
        input: to,
      });
    }
  });
export type TransferListQuery = z.infer<typeof transferListQuerySchema>;

/** P6.TRF.02 query: `status` default (service) 2 — in transit. */
export const myTransfersQuerySchema = z.object({ status: statuses.optional() });
export type MyTransfersQuery = z.infer<typeof myTransfersQuerySchema>;

// ———— responses ————

const employeeRefSchema = z.strictObject({ id: z.uuid(), display_name: z.string() });
const flagSchema = z.enum(['short', 'over']);

/** OpenAPI `TransferItem` — `difference` = received − sent. */
export const transferItemSchema = z.strictObject({
  id: z.uuid(),
  product: productRefSchema,
  quantity_sent: z.int(),
  quantity_received: z.int().nullable(),
  difference: z.int().nullable(),
  difference_reason: z.string().nullable(),
  flag: flagSchema.nullable(),
});
export type TransferItem = z.infer<typeof transferItemSchema>;

/** OpenAPI `StockTransfer`. */
export const stockTransferSchema = z.strictObject({
  id: z.uuid(),
  status: codeOf(StockTransferStatus),
  from_branch_id: z.uuid(),
  to_branch_id: z.uuid(),
  receiver_type: receiverType,
  receiver_employee: employeeRefSchema.nullable(),
  notes: z.string().nullable(),
  items: z.array(transferItemSchema),
  totals: z.strictObject({
    sent: z.int(),
    received: z.int().nullable(),
    short: z.int(),
    over: z.int(),
  }),
  created_by: userRefSchema,
  created_at: wireDateTime,
  sent_at: wireDateTime.nullable(),
  sent_by: userRefSchema.nullable(),
  received_at: wireDateTime.nullable(),
  received_by: userRefSchema.nullable(),
  cancelled_at: wireDateTime.nullable(),
  can_receive: z.boolean(),
  actions: z.strictObject({
    can_edit: z.boolean(),
    can_send: z.boolean(),
    can_cancel: z.boolean(),
  }),
  updated_at: wireDateTime,
});
export type StockTransfer = z.infer<typeof stockTransferSchema>;

/** OpenAPI `StockTransferWithWarnings` — the answer of send and receive. */
export const stockTransferWithWarningsSchema = stockTransferSchema.extend({
  warnings: z.array(warningSchema),
});
export type StockTransferWithWarnings = z.infer<typeof stockTransferWithWarningsSchema>;

/** OpenAPI `TransferListItem`. */
export const transferListItemSchema = z.strictObject({
  id: z.uuid(),
  status: codeOf(StockTransferStatus),
  from_branch_id: z.uuid(),
  to_branch_id: z.uuid(),
  receiver_type: receiverType,
  receiver_employee: employeeRefSchema.nullable(),
  line_count: z.int(),
  quantity_sent: z.int(),
  quantity_received: z.int().nullable(),
  flags: z.array(z.enum(TRANSFER_FLAGS)),
  created_at: wireDateTime,
  sent_at: wireDateTime.nullable(),
  received_at: wireDateTime.nullable(),
});
export type TransferListItem = z.infer<typeof transferListItemSchema>;
