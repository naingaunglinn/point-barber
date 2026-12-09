import type { BusinessDate } from '@point/shared';

import type { CalendarParams } from './calendar.keys';
import type { CalendarView } from './url-state';
import { weekRange } from './week';

// What the Week, Barber and List views read and whom they show (add-booking-calendar-views design D2 · D3 · D4):
// pure, so the screen only wires them.

/**
 * The employee of the Week view and the Barber view: the one the address names when the picker lists them, else
 * the caller when they are listed, else the first in `employee_code` order (owner CAL-2 ★). `people` is the answer
 * of P1.EMP.09; null when nobody is listed.
 */
export function employeeOf(
  requested: string | null,
  people: readonly { readonly id: string; readonly employee_code: string }[],
  own: string | null,
): string | null {
  const has = (id: string | null): id is string =>
    id !== null && people.some((person) => person.id === id);
  if (has(requested)) return requested;
  if (has(own)) return own;
  const first = [...people].sort((a, b) => a.employee_code.localeCompare(b.employee_code))[0];
  return first?.id ?? null;
}

/**
 * The feed and roster parameters of a view: the Barber view reads one employee with no branch, the Week view one
 * employee at the branch for the week's 7 dates, the Day and List views the branch for the one date. Cancelled
 * bookings are asked for only when the status filter holds Cancelled.
 */
export function paramsOf(input: {
  readonly view: CalendarView;
  readonly barberView: boolean;
  readonly branchId: string;
  readonly employeeId: string | null;
  readonly date: BusinessDate;
  readonly includeCancelled: boolean;
}): CalendarParams | null {
  const cancelled = input.includeCancelled ? { include_cancelled: true } : {};
  if (input.barberView) {
    if (input.employeeId === null) return null;
    const { from, to } =
      input.view === 'week' ? weekRange(input.date) : { from: input.date, to: input.date };
    return { employee_id: input.employeeId, from, to, ...cancelled };
  }
  if (input.view === 'week') {
    if (input.employeeId === null) return null;
    const { from, to } = weekRange(input.date);
    return { branch_id: input.branchId, employee_id: input.employeeId, from, to, ...cancelled };
  }
  return { branch_id: input.branchId, from: input.date, to: input.date, ...cancelled };
}
