import {
  ErrorCode,
  type FieldError,
  FieldIssueCode,
  ReceiverType,
  StockTransferStatus,
  type TransferFlag,
  type TransferReceive,
} from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';

// The pure rules of a transfer (add-stock-transfers design D4 · D5 · D7 · D8): the line flag and totals, the
// flags of a list row, the receiver shape of a merged row, and the receive body against the lines. Nothing here
// reads the database or the clock, so each rule is tested without a request.

export interface QuantityLine {
  readonly quantity_sent: number;
  readonly quantity_received: number | null;
}

/** `short` when less arrived than was sent, `over` when more, null when equal or not received yet (D8). */
export function lineFlag(line: QuantityLine): 'short' | 'over' | null {
  if (line.quantity_received === null) return null;
  if (line.quantity_received < line.quantity_sent) return 'short';
  return line.quantity_received > line.quantity_sent ? 'over' : null;
}

/** `received − sent`, null before the receipt. */
export function lineDifference(line: QuantityLine): number | null {
  return line.quantity_received === null ? null : line.quantity_received - line.quantity_sent;
}

/** `{ sent, received, short, over }` of the lines; `received` is null until every line has one (D8). */
export function totalsOf(lines: readonly QuantityLine[]) {
  let sent = 0;
  let received: number | null = 0;
  let short = 0;
  let over = 0;
  for (const line of lines) {
    sent += line.quantity_sent;
    received =
      line.quantity_received === null || received === null
        ? null
        : received + line.quantity_received;
    const difference = lineDifference(line);
    if (difference !== null && difference < 0) short -= difference;
    if (difference !== null && difference > 0) over += difference;
  }
  return { sent, received, short, over };
}

/** `flags[]` of a list row: `in_transit` for SENT, `short` / `over` for a RECEIVED transfer with such a line. */
export function listFlags(row: {
  status: number;
  short_lines: number;
  over_lines: number;
}): TransferFlag[] {
  if (row.status === StockTransferStatus.SENT) return ['in_transit'];
  if (row.status !== StockTransferStatus.RECEIVED) return [];
  return [
    ...(row.short_lines > 0 ? (['short'] as const) : []),
    ...(row.over_lines > 0 ? (['over'] as const) : []),
  ];
}

const validation = (errors: FieldError[]) =>
  new ProblemException(ErrorCode.VALIDATION, 400, { errors });

/**
 * D4 — the receiver of the merged row: type 1 needs an employee, type 2 none (the DB `stock_transfers_receiver_chk`).
 * Switching to type 2 clears the employee, so only a body that names one for type 2 is wrong (the schema's job).
 */
export function mergedReceiver(
  stored: { receiver_type: number; receiver_employee_id: string | null },
  body: { receiver_type?: number; receiver_employee_id?: string | null },
): { receiver_type: number; receiver_employee_id: string | null } {
  const receiver_type = body.receiver_type ?? stored.receiver_type;
  if (receiver_type === ReceiverType.BRANCH_STAFF) {
    return { receiver_type, receiver_employee_id: null };
  }
  const switched = receiver_type !== stored.receiver_type;
  const receiver_employee_id =
    body.receiver_employee_id ?? (switched ? null : stored.receiver_employee_id);
  if (receiver_employee_id === null) {
    throw validation([{ field: 'receiver_employee_id', code: FieldIssueCode.INVALID_VALUE }]);
  }
  return { receiver_type, receiver_employee_id };
}

/** D7 step 2: the body lists every line exactly once — a missing, repeated or foreign `item_id` is 400 on `items`. */
export function assertEveryLineOnce(lineIds: readonly string[], body: TransferReceive): void {
  const sent = body.items.map((item) => item.item_id);
  const known = new Set(lineIds);
  const once = new Set(sent);
  if (sent.length !== once.size || once.size !== known.size || !sent.every((id) => known.has(id))) {
    throw validation([{ field: 'items', code: FieldIssueCode.INVALID_VALUE }]);
  }
}

/**
 * D7 step 2: a line whose quantity differs needs a reason — 400 `reason_required`, one `errors[]` item per line
 * (`items[n].difference_reason`, n = the position in the body).
 */
export function assertReasons(
  lines: readonly (QuantityLine & { id: string })[],
  body: TransferReceive,
): void {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const errors: FieldError[] = body.items.flatMap((item, index) => {
    const line = byId.get(item.item_id);
    const differs = line !== undefined && item.quantity_received !== line.quantity_sent;
    return differs && (item.difference_reason ?? null) === null
      ? [{ field: `items[${index}].difference_reason`, code: ErrorCode.REASON_REQUIRED }]
      : [];
  });
  if (errors.length > 0) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400, { errors });
}
