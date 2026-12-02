import {
  type BusinessDate,
  type Mmk,
  type Purchase,
  type PurchaseCreate,
  type PurchaseItemInput,
  type PurchaseUpdate,
  PurchaseLimits,
  moneyFromWire,
  moneyToWire,
  multiplyMoney,
  normalizeDigits,
  sumMoney,
  toMmtIso,
} from '@point/shared';
import type { FieldError } from '@point/ui';

// The draft form's values and the rules around them (add-purchases design D11 · PU1 ★ · PU3 ★ · AD-STK-03 ·
// AD-FORM-13): the lines start with an empty quantity and an empty unit cost (null, never 0); the line totals
// and the totals per branch are shown as typed — computed here with the money helpers on `Mmk` only, a display
// of what the Save will send, never a figure the API takes (the API computes its own totals — CG-MONEY-03).
// The purchase date is a date only: today is saved as the time of saving, an earlier date as 12:00 AM of that
// day in Myanmar Time.

/** The product of a line, as the picker gave it (kept for display; only `id` is sent). */
export interface LineProduct {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sku: string | null;
}

export interface LineValues {
  /** A client key; the stored line's own id is `id`. */
  readonly key: string;
  /** The stored line this row is, kept so a replace-by-id keeps the unchanged ones (P6.PUR.05). */
  readonly id: string | null;
  readonly branchId: string;
  readonly product: LineProduct | null;
  /** The quantity as typed: whole pieces. */
  readonly quantity: string;
  readonly unitCost: Mmk | null;
}

export interface PurchaseFormValues {
  readonly supplierId: string | null;
  readonly invoice: string;
  readonly date: BusinessDate | null;
  readonly notes: string;
  readonly lines: readonly LineValues[];
}

export function emptyValues(today: BusinessDate): PurchaseFormValues {
  return { supplierId: null, invoice: '', date: today, notes: '', lines: [] };
}

/** The form of a stored draft. */
export function valuesOfPurchase(purchase: Purchase): PurchaseFormValues {
  return {
    supplierId: purchase.supplier?.id ?? null,
    invoice: purchase.invoice_reference ?? '',
    date: purchase.business_date,
    notes: purchase.notes ?? '',
    lines: purchase.items.map((item) => ({
      key: item.id,
      id: item.id,
      branchId: item.branch_id,
      product: {
        id: item.product.id,
        name_mm: item.product.name_mm,
        name_en: item.product.name_en,
        sku: item.product.sku,
      },
      quantity: String(item.quantity),
      unitCost: moneyFromWire(item.unit_cost_amount),
    })),
  };
}

const WHOLE_NUMBER = /^\d+$/;

/** The quantity typed (Myanmar digits too), or null when it is empty or not a whole number. */
export function quantityOf(text: string): number | null {
  const digits = normalizeDigits(text).trim();
  return WHOLE_NUMBER.test(digits) ? Number(digits) : null;
}

/** The line total of a line whose quantity and unit cost are both typed. */
export function lineTotalOf(line: LineValues): Mmk | null {
  const quantity = quantityOf(line.quantity);
  return quantity === null || line.unitCost === null
    ? null
    : multiplyMoney(line.unitCost, quantity);
}

export interface BranchTotal {
  readonly branchId: string;
  readonly lines: number;
  readonly quantity: number;
  readonly amount: Mmk;
}

/** The totals per branch of the lines typed so far, in the order the branches first appear. */
export function branchTotalsOf(lines: readonly LineValues[]): readonly BranchTotal[] {
  const order: string[] = [];
  const by = new Map<string, { lines: number; quantity: number; amounts: Mmk[] }>();
  for (const line of lines) {
    if (line.branchId === '') continue;
    let entry = by.get(line.branchId);
    if (entry === undefined) {
      entry = { lines: 0, quantity: 0, amounts: [] };
      by.set(line.branchId, entry);
      order.push(line.branchId);
    }
    entry.lines += 1;
    entry.quantity += quantityOf(line.quantity) ?? 0;
    entry.amounts.push(lineTotalOf(line) ?? (0n as Mmk));
  }
  return order.flatMap((branchId) => {
    const entry = by.get(branchId);
    return entry === undefined
      ? []
      : [
          {
            branchId,
            lines: entry.lines,
            quantity: entry.quantity,
            amount: sumMoney(entry.amounts),
          },
        ];
  });
}

/** The sum of the branch totals. */
export function grandTotalOf(totals: readonly BranchTotal[]): Mmk {
  return sumMoney(totals.map((total) => total.amount));
}

// ———— validation ————

export interface LineErrors {
  readonly branch?: FieldError;
  readonly product?: FieldError;
  readonly quantity?: FieldError;
  readonly unitCost?: FieldError;
}

export interface FormErrors {
  readonly date?: FieldError;
  /** No line at all. */
  readonly lines?: FieldError;
  readonly byLine: Readonly<Record<string, LineErrors>>;
}

const REQUIRED: FieldError = { code: 'required' };
const WIRE_MAX = BigInt(Number.MAX_SAFE_INTEGER);

function lineErrorsOf(line: LineValues): LineErrors {
  const quantity = quantityOf(line.quantity);
  const tooBig = (maximum: number): FieldError => ({ code: 'too_big', params: { maximum } });
  const total = lineTotalOf(line);
  return {
    ...(line.branchId === '' ? { branch: REQUIRED } : {}),
    ...(line.product === null ? { product: REQUIRED } : {}),
    ...(line.quantity.trim() === ''
      ? { quantity: REQUIRED }
      : quantity === null
        ? { quantity: { code: 'invalid_type' } }
        : quantity < 1
          ? { quantity: { code: 'too_small', params: { minimum: 1 } } }
          : quantity > PurchaseLimits.QUANTITY_MAX
            ? { quantity: tooBig(PurchaseLimits.QUANTITY_MAX) }
            : {}),
    ...(line.unitCost === null
      ? { unitCost: REQUIRED }
      : total !== null && total > WIRE_MAX
        ? { unitCost: tooBig(Number.MAX_SAFE_INTEGER) }
        : {}),
  };
}

/** The refusals of Save while a quantity or a cost is empty (spec "The purchase form"), field by field. */
export function validate(values: PurchaseFormValues, today: BusinessDate): FormErrors {
  const byLine: Record<string, LineErrors> = {};
  for (const line of values.lines) {
    const errors = lineErrorsOf(line);
    if (Object.keys(errors).length > 0) byLine[line.key] = errors;
  }
  return {
    ...(values.date === null
      ? { date: REQUIRED }
      : values.date > today
        ? { date: { code: 'date_in_future' } }
        : {}),
    ...(values.lines.length === 0 ? { lines: REQUIRED } : {}),
    byLine,
  };
}

export function hasErrors(errors: FormErrors): boolean {
  return (
    errors.date !== undefined || errors.lines !== undefined || Object.keys(errors.byLine).length > 0
  );
}

// ———— request bodies ————

/** `purchased_at` of a chosen date: today is the time of saving, an earlier date 12:00 AM MMT (PU1 ★). */
export function purchasedAtOf(date: BusinessDate, today: BusinessDate, now: Date): string {
  return date === today ? toMmtIso(now) : `${date}T00:00:00+06:30`;
}

/** The lines as the API takes them; a line is sent only once its quantity and unit cost are typed. */
export function itemsOf(lines: readonly LineValues[]): PurchaseItemInput[] {
  return lines.flatMap((line) => {
    const quantity = quantityOf(line.quantity);
    if (line.product === null || quantity === null || line.unitCost === null) return [];
    return [
      {
        ...(line.id === null ? {} : { id: line.id }),
        branch_id: line.branchId,
        product_id: line.product.id,
        quantity,
        unit_cost_amount: moneyToWire(line.unitCost),
      },
    ];
  });
}

/** P6.PUR.02 body. A blank invoice or note is sent as null (D-DB-04). */
export function createBodyOf(values: PurchaseFormValues, purchasedAt: string): PurchaseCreate {
  return {
    supplier_id: values.supplierId,
    invoice_reference: values.invoice.trim() === '' ? null : values.invoice.trim(),
    purchased_at: purchasedAt,
    notes: values.notes.trim() === '' ? null : values.notes.trim(),
    items: itemsOf(values.lines),
  };
}

/** The header members that differ from the stored draft; null when none does (no request is made). */
export function headerChanges(
  before: PurchaseFormValues,
  after: PurchaseFormValues,
  purchasedAt: () => string,
): Omit<PurchaseUpdate, 'expected_updated_at'> | null {
  const change: {
    supplier_id?: string | null;
    invoice_reference?: string | null;
    purchased_at?: string;
    notes?: string | null;
  } = {};
  if (before.supplierId !== after.supplierId) change.supplier_id = after.supplierId;
  if (before.invoice.trim() !== after.invoice.trim()) {
    change.invoice_reference = after.invoice.trim() === '' ? null : after.invoice.trim();
  }
  if (before.notes.trim() !== after.notes.trim()) {
    change.notes = after.notes.trim() === '' ? null : after.notes.trim();
  }
  if (before.date !== after.date) change.purchased_at = purchasedAt();
  return Object.keys(change).length === 0 ? null : change;
}

/** Whether the lines differ from the stored ones — the replace is sent only then. */
export function linesChanged(before: PurchaseFormValues, after: PurchaseFormValues): boolean {
  const key = (lines: readonly LineValues[]) =>
    JSON.stringify(
      lines.map((line) => [
        line.id,
        line.branchId,
        line.product?.id ?? null,
        quantityOf(line.quantity),
        line.unitCost === null ? null : moneyToWire(line.unitCost),
      ]),
    );
  return key(before.lines) !== key(after.lines);
}

/** The header members of the form, as a stored draft holds them. */
export function headerOf(
  values: PurchaseFormValues,
): Pick<PurchaseFormValues, 'supplierId' | 'invoice' | 'date' | 'notes'> {
  return {
    supplierId: values.supplierId,
    invoice: values.invoice,
    date: values.date,
    notes: values.notes,
  };
}

/** The refusals of the form's own check and of the API for one line; the form's own come first. */
export function mergeLine(
  own: LineErrors | undefined,
  server: LineErrors | undefined,
): LineErrors | undefined {
  if (own === undefined) return server;
  if (server === undefined) return own;
  return { ...server, ...own };
}
