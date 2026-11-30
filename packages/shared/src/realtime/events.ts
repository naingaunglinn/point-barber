import { z } from 'zod';

import { ExpenseSource, ExpenseStatus, ManualIncomeStatus } from '../constants/status.js';
import { codeOf } from '../schemas/wire.js';

// The realtime event catalogue (API-RT-02 · ADR-008 action item 2 · add-realtime-gateway design D3).
// Whichever change merges first creates this file; add-realtime-gateway adds its ten entries, the
// envelope and the guards, and keeps `defineRealtimeEvent` exactly as written here. An entry has a strict
// payload (an undeclared member is refused), an optional entity the envelope lifts, and no money or text
// member (the catalogue tests of each change pin that).

export interface RealtimeEventDefinition<N extends string, P extends z.ZodType> {
  readonly name: N;
  readonly payload: P;
  /** The entity the envelope names: its type and the payload member that holds its id; null = none. */
  readonly entity: { readonly type: string; readonly id_member: string } | null;
  /** Events of one family are coalesced together per branch (ADR-008). */
  readonly family?: 'visit_sale';
}

/** Declares one catalogue entry. */
export function defineRealtimeEvent<const N extends string, P extends z.ZodType>(
  definition: RealtimeEventDefinition<N, P>,
): RealtimeEventDefinition<N, P> {
  return definition;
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

/** The catalogue, in the order its entries were added. */
export const REALTIME_EVENTS = [expenseUpdated, incomeUpdated] as const;

export type RealtimeEventName = (typeof REALTIME_EVENTS)[number]['name'];

/** Every name of the catalogue. */
export const REALTIME_EVENT_NAMES: readonly RealtimeEventName[] = REALTIME_EVENTS.map(
  (event) => event.name,
);
