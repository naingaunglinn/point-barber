import { ErrorCode, type FieldError, FieldIssueCode, ReceiverType } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';

// The pure rules of a transfer (add-stock-transfers design D4 · D5 · D8): the line flag and totals, the
// flags of a list row, and the receiver shape of a merged row. Nothing here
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
