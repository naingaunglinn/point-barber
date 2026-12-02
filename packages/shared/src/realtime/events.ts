import { z } from 'zod';

import {
  CashOutAccountingType,
  CashOutState,
  EmployeeReceivableStatus,
  ExpenseSource,
  ExpenseStatus,
  ManualIncomeStatus,
} from '../constants/status.js';
import { codeOf, wireDate } from '../schemas/wire.js';

// The realtime event catalogue (API-RT-02 · add-realtime-gateway design D3). Created by add-receivables
// task 1.5 with `defineRealtimeEvent` and the one row of this change as add-realtime-gateway defines
// them (the first merge creates the file); the other entries come with their changes.

/** What an entry says about the envelope's `entity_type` / `entity_id` (design D3); null = none. */
export interface RealtimeEntity {
  readonly type: string;
  readonly id_member: string;
}

export interface RealtimeEventEntry<Shape extends z.ZodRawShape = z.ZodRawShape> {
  readonly name: string;
  readonly payload: z.ZodObject<Shape, z.core.$strict>;
  readonly entity: RealtimeEntity | null;
}

export function defineRealtimeEvent<Shape extends z.ZodRawShape>(entry: {
  name: string;
  payload: z.ZodObject<Shape, z.core.$strict>;
  entity: RealtimeEntity | null;
}): RealtimeEventEntry<Shape> {
  return entry;
}

/** `change` of `expense.updated` and `income.updated` (P7 §11; an attachment add is `edited`). */
export const FINANCE_CHANGES = ['created', 'edited', 'approved', 'rejected', 'deleted'] as const;

/** add-expenses-incomes task 1.8 — every write of an expense, any source (P7-RULE-19). */
export const expenseUpdated = defineRealtimeEvent({
  name: 'expense.updated',
  payload: z.strictObject({
    expense_id: z.uuid(),
    branch_id: z.uuid().nullable(),
    status: codeOf(ExpenseStatus),
    source: codeOf(ExpenseSource),
    change: z.enum(FINANCE_CHANGES),
  }),
  entity: { type: 'expenses', id_member: 'expense_id' },
});

/** add-expenses-incomes task 1.8 — every write of a manual income. */
export const incomeUpdated = defineRealtimeEvent({
  name: 'income.updated',
  payload: z.strictObject({
    income_id: z.uuid(),
    branch_id: z.uuid().nullable(),
    status: codeOf(ManualIncomeStatus),
    in_drawer: z.boolean(),
    change: z.enum(FINANCE_CHANGES),
  }),
  entity: { type: 'manual_incomes', id_member: 'income_id' },
});

const cashOutPayload = z.strictObject({
  cash_out_id: z.uuid(),
  branch_id: z.uuid(),
  business_date: wireDate,
  accounting_type: codeOf(CashOutAccountingType),
  state: z.enum(CashOutState),
});

const cashReturnPayload = z.strictObject({
  cash_return_id: z.uuid(),
  cash_out_id: z.uuid(),
  branch_id: z.uuid(),
  business_date: wireDate,
});

/** add-cash-outs-returns task 2.3 · P7 §11: a cash out was recorded (room `branch:<cash out branch>`); no amount, name or note. */
export const cashOutCreated = defineRealtimeEvent({
  name: 'cash_out.created',
  payload: cashOutPayload,
  entity: { type: 'cash_outs', id_member: 'cash_out_id' },
});

/** An edit, cancel, return create / cancel or the month-end conversion changed a cash out. */
export const cashOutUpdated = defineRealtimeEvent({
  name: 'cash_out.updated',
  payload: cashOutPayload,
  entity: { type: 'cash_outs', id_member: 'cash_out_id' },
});

/** A cash return was recorded (rooms: the returning branch and, when it differs, the cash out's branch). */
export const cashReturnCreated = defineRealtimeEvent({
  name: 'cash_return.created',
  payload: cashReturnPayload,
  entity: { type: 'cash_returns', id_member: 'cash_return_id' },
});

export const cashReturnCancelled = defineRealtimeEvent({
  name: 'cash_return.cancelled',
  payload: cashReturnPayload,
  entity: { type: 'cash_returns', id_member: 'cash_return_id' },
});

/**
 * Part 5 §15 · P5-RULE-19: a receivable was issued, changed, repaid or cancelled. Ids and status only —
 * no amount, no reason: the client refetches the authorised resource.
 */
export const receivableChanged = defineRealtimeEvent({
  name: 'receivable.changed',
  payload: z.strictObject({
    receivable_id: z.uuid(),
    employee_id: z.uuid(),
    status: codeOf(EmployeeReceivableStatus),
  }),
  entity: { type: 'employee_receivables', id_member: 'receivable_id' },
});

/** The catalogue, in alphabetical order. */
export const REALTIME_EVENTS = [
  cashOutCreated,
  cashOutUpdated,
  cashReturnCancelled,
  cashReturnCreated,
  expenseUpdated,
  incomeUpdated,
  receivableChanged,
] as const;

export type RealtimeEventName = (typeof REALTIME_EVENTS)[number]['name'];

/** Every name of the catalogue. */
export const REALTIME_EVENT_NAMES: readonly RealtimeEventName[] = REALTIME_EVENTS.map(
  (event) => event.name,
);
