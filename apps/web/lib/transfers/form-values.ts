import { z } from 'zod';

import {
  CATALOGUE_CODE_PREFIX,
  ErrorCode,
  type StockTransfer,
  type TransferCreate,
  type TransferItemsReplace,
  type TransferReceive,
  type TransferUpdate,
  ReceiverType,
  TransferLimits,
  transferCreateSchema,
  transferReceiveSchema,
} from '@point/shared';

// add-stock-transfers — the draft form's and the receive form's values and the bodies they become (P6.TRF.03 /
// 05 / 06 / 08 · AD-FORM-03 / 04 · AD-STK-04 · design D4 · D5 · D7 · D11). Every value is the text of its input; the
// body is checked by the API's own schema, so the form shows the messages the API would send, on the same members.
// A line's quantity starts empty (AD-STK-04): blank is the `too_small` of the bound, which the form reads as
// "required"; a text that is no whole number is the schema's `invalid_type`.

export interface TransferLineValues {
  /** The id of the stored draft line; '' for a line added in this form (named `line_id`: RHF owns `id`). */
  line_id: string;
  product_id: string;
  name_mm: string;
  name_en: string | null;
  sku: string | null;
  quantity_sent: string;
}

export interface TransferFormValues {
  from_branch_id: string | undefined;
  to_branch_id: string | undefined;
  /** `ReceiverType` as text, so a ChoiceGroup can hold it; undefined = not chosen yet. */
  receiver_type: string | undefined;
  receiver_employee_id: string | undefined;
  notes: string;
  items: TransferLineValues[];
}

export const RECEIVER_ONE = String(ReceiverType.EMPLOYEE);
export const RECEIVER_ALL = String(ReceiverType.BRANCH_STAFF);

const WHOLE = /^\d+$/;

/** The quantity of an input: blank → 0 (the bound's "required"), digits → the number, other text → NaN. */
function quantityOf(text: string): number {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  return WHOLE.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/** The body of the values: the receiver only for "One person", a line's `id` only when it is stored. */
function createBody(values: TransferFormValues): unknown {
  return {
    from_branch_id: values.from_branch_id,
    to_branch_id: values.to_branch_id,
    receiver_type: values.receiver_type === undefined ? undefined : Number(values.receiver_type),
    receiver_employee_id:
      values.receiver_type === RECEIVER_ONE ? values.receiver_employee_id : null,
    notes: values.notes,
    items: values.items.map((line) => ({
      ...(line.line_id === '' ? {} : { id: line.line_id }),
      product_id: line.product_id,
      quantity_sent: quantityOf(line.quantity_sent),
    })),
  };
}

/** The draft form's schema (new and edit): the inputs → the body → the API's schema. */
export const draftFormSchema: z.ZodType<TransferCreate, TransferFormValues> = z
  .custom<TransferFormValues>()
  .transform((values): unknown => createBody(values))
  .pipe(transferCreateSchema);

/** A new transfer: nothing chosen yet but the sending branch (the switcher's, when the caller may draft there). */
export function emptyDraftValues(fromBranchId: string | undefined): TransferFormValues {
  return {
    from_branch_id: fromBranchId,
    to_branch_id: undefined,
    receiver_type: undefined,
    receiver_employee_id: undefined,
    notes: '',
    items: [],
  };
}

/** The stored draft as form values. */
export function draftValuesOf(transfer: StockTransfer): TransferFormValues {
  return {
    from_branch_id: transfer.from_branch_id,
    to_branch_id: transfer.to_branch_id,
    receiver_type: String(transfer.receiver_type),
    receiver_employee_id: transfer.receiver_employee?.id,
    notes: transfer.notes ?? '',
    items: transfer.items.map((item) => ({
      line_id: item.id,
      product_id: item.product.id,
      name_mm: item.product.name_mm,
      name_en: item.product.name_en,
      sku: item.product.sku,
      quantity_sent: String(item.quantity_sent),
    })),
  };
}

/**
 * What an edit sends: the header members that changed (P6.TRF.05 — the receiver pair together) and the lines
 * when they changed (P6.TRF.06 — every line, stored ones by `id`). Either is null when nothing of it changed.
 */
export function draftChanges(
  stored: Pick<
    StockTransfer,
    'to_branch_id' | 'receiver_type' | 'receiver_employee' | 'notes' | 'items'
  >,
  body: TransferCreate,
): {
  readonly header: Omit<TransferUpdate, 'expected_updated_at'> | null;
  readonly items: TransferItemsReplace['items'] | null;
} {
  const receiverChanged =
    body.receiver_type !== stored.receiver_type ||
    (body.receiver_employee_id ?? null) !== (stored.receiver_employee?.id ?? null);
  const header = {
    ...(body.to_branch_id === stored.to_branch_id ? {} : { to_branch_id: body.to_branch_id }),
    ...(receiverChanged
      ? {
          receiver_type: body.receiver_type,
          receiver_employee_id: body.receiver_employee_id ?? null,
        }
      : {}),
    ...((body.notes ?? null) === stored.notes ? {} : { notes: body.notes ?? null }),
  };
  const same =
    body.items.length === stored.items.length &&
    body.items.every((line, index) => {
      const old = stored.items[index];
      return (
        old !== undefined &&
        old.id === line.id &&
        old.product.id === line.product_id &&
        old.quantity_sent === line.quantity_sent
      );
    });
  return {
    header: Object.keys(header).length === 0 ? null : header,
    items: same ? null : body.items,
  };
}

// ———— the receive form ————

export interface ReceiveLineValues {
  item_id: string;
  /** Prefilled with the sent quantity (AD-STK-04). */
  quantity_received: string;
  difference_reason: string;
}

export interface ReceiveFormValues {
  items: ReceiveLineValues[];
}

/** The receive form's starting values: every line as sent, no reason. */
export function receiveValuesOf(transfer: Pick<StockTransfer, 'items'>): ReceiveFormValues {
  return {
    items: transfer.items.map((item) => ({
      item_id: item.id,
      quantity_received: String(item.quantity_sent),
      difference_reason: '',
    })),
  };
}

/**
 * The receive body: a reason travels only on a line whose quantity differs (the API stores none on a matching
 * line), and a blank quantity is -1 — the schema's `too_small`, read as "required".
 */
function receiveBody(
  values: ReceiveFormValues,
  sent: (itemId: string) => number | undefined,
): unknown {
  return {
    items: values.items.map((line) => {
      const trimmed = line.quantity_received.trim();
      const quantity = trimmed === '' ? -1 : WHOLE.test(trimmed) ? Number(trimmed) : Number.NaN;
      return {
        item_id: line.item_id,
        quantity_received: quantity,
        ...(quantity === sent(line.item_id) ? {} : { difference_reason: line.difference_reason }),
      };
    }),
  };
}

/**
 * The receive form's schema over the transfer's lines. A differing line without a reason is the API's
 * `reason_required` (400, at `items[n].difference_reason`), so it is checked here with the same code.
 */
export function receiveFormSchema(
  lines: readonly { readonly id: string; readonly quantity_sent: number }[],
): z.ZodType<TransferReceive, ReceiveFormValues> {
  const sent = (itemId: string) => lines.find((line) => line.id === itemId)?.quantity_sent;
  return z
    .custom<ReceiveFormValues>()
    .transform((values): unknown => receiveBody(values, sent))
    .pipe(transferReceiveSchema)
    .superRefine((body, ctx) => {
      body.items.forEach((line, index) => {
        if (line.quantity_received === sent(line.item_id)) return;
        if ((line.difference_reason ?? '').trim() === '') {
          ctx.addIssue({
            code: 'custom',
            message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.REASON_REQUIRED}`,
            path: ['items', index, 'difference_reason'],
          });
        }
      });
    });
}

/** The difference of a typed quantity against the sent one: > 0 over, < 0 short, 0 none; null for no number. */
export function differenceOf(received: string, sent: number): number | null {
  const trimmed = received.trim();
  if (!WHOLE.test(trimmed)) return null;
  const quantity = Number(trimmed);
  return quantity > TransferLimits.QUANTITY_MAX ? null : quantity - sent;
}
