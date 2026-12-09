import { z } from 'zod';

import {
  BookingChannel,
  BookingStatus,
  CashOutAccountingType,
  CashOutState,
  EmployeeReceivableStatus,
  ExpenseSource,
  ExpenseStatus,
  ImportJobStatus,
  LeaveStatus,
  LocationType,
  ManualIncomeStatus,
  PayrollRunStatus,
  ProxyReason,
  ReceiverType,
  RevokeReason,
  StockCountStatus,
  VisitStatus,
} from '../constants/status.js';
import { NotificationCategory } from '../shapes.js';
import { ErrorCode } from '../constants/error-codes.js';
import { codeOf, wireDate, wireDateTime } from '../schemas/wire.js';
import { SETTING_KEYS } from '../settings/catalogue.js';
import {
  GENERATED_FILE_NAME_PATTERN,
  NOTIFICATION_TYPE_CODE_PATTERN,
  RECEIPT_NUMBER_PATTERN,
} from './guards.js';

// The realtime event catalogue (API-RT-02 · add-realtime-gateway design D3). Created by add-receivables
// task 1.5 with `defineRealtimeEvent` and the one row of this change as add-realtime-gateway defines
// them (the first merge creates the file); add-realtime-gateway task 1.4 adds `family` and its ten entries;
// the other entries come with their changes. The catalogue is in alphabetical order.

/** What an entry says about the envelope's `entity_type` / `entity_id` (design D3); null = none. */
export interface RealtimeEntity {
  readonly type: string;
  readonly id_member: string;
}

/** The coalescing family of the Part 4 events (ADR-008 · RT-1): `visit.*` and `sale.*`, one per branch per second. */
export type RealtimeFamily = 'visit_sale';

export interface RealtimeEventEntry<Shape extends z.ZodRawShape = z.ZodRawShape> {
  readonly name: string;
  readonly payload: z.ZodObject<Shape, z.core.$strict>;
  readonly entity: RealtimeEntity | null;
  readonly family?: RealtimeFamily;
}

export function defineRealtimeEvent<Shape extends z.ZodRawShape>(entry: {
  name: string;
  payload: z.ZodObject<Shape, z.core.$strict>;
  entity: RealtimeEntity | null;
  family?: RealtimeFamily;
}): RealtimeEventEntry<Shape> {
  return entry;
}

/** `entity` of `catalogue.changed` (Part 2 §13) — the closed list, never a name. */
export const CATALOGUE_ENTITIES = ['category', 'service', 'options', 'prices'] as const;

/**
 * Part 2 §13 · API-RT-03 (add-service-prices task 4.9): the catalogue changed — every PWA of the branch
 * refetches its reference data (AD-PERF-03). Ids only; `branch_id` is the affected branch of a price write and
 * is absent for a company-wide entity. The envelope lifts `branch_id` and names no entity.
 */
export const catalogueChanged = defineRealtimeEvent({
  name: 'catalogue.changed',
  payload: z.strictObject({
    entity: z.enum(CATALOGUE_ENTITIES),
    id: z.uuid(),
    branch_id: z.uuid().optional(),
  }),
  entity: null,
});

/** `action` of `attendance.clocked` (Part 5 §15): a self clock-in / out, an automatic close, a manager's entry, a correction, a void. */
export const ATTENDANCE_CLOCK_ACTIONS = [
  'in',
  'out',
  'auto_out',
  'manual',
  'corrected',
  'voided',
] as const;

/**
 * Part 5 §15 · P5-RULE-19 · add-attendance-clock design D7a: an attendance record was clocked in or out,
 * closed by the rule, entered, corrected or voided. Ids, the action and the time only (owner RT-11 = B): no
 * name, note, amount or coordinate. The envelope lifts `branch_id` and `actor_user_id`, so the socket
 * `data` is `{ record_id, employee_id, action, at }`. Rooms: the employee's `user:` room and the `user:`
 * rooms of the `attendance.view` holders of the branch — never `branch:` or `company`.
 */
export const attendanceClocked = defineRealtimeEvent({
  name: 'attendance.clocked',
  payload: z.strictObject({
    record_id: z.uuid(),
    employee_id: z.uuid(),
    branch_id: z.uuid(),
    action: z.enum(ATTENDANCE_CLOCK_ACTIONS),
    at: wireDateTime,
    actor_user_id: z.uuid().nullable(),
  }),
  entity: { type: 'attendance_records', id_member: 'record_id' },
});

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

/** add-data-export 3.6 · Part 8 §15: a background export finished or failed, to `user:<requester>` only; ids, status, the generated file name and an error code - no message. */
export const exportReady = defineRealtimeEvent({
  name: 'export.ready',
  payload: z.strictObject({
    export_id: z.uuid(),
    status: z.enum(['completed', 'failed']),
    file_name: z.string().regex(GENERATED_FILE_NAME_PATTERN),
    error_code: z.enum(ErrorCode).optional(),
  }),
  entity: { type: 'exports', id_member: 'export_id' },
});

/** add-data-import task 1.6 · P8-RULE-07: a job changed status or finished a phase (no file name, row or text). */
export const importUpdated = defineRealtimeEvent({
  name: 'import.updated',
  payload: z.strictObject({
    import_id: z.uuid(),
    status: codeOf(ImportJobStatus),
  }),
  entity: { type: 'import_jobs', id_member: 'import_id' },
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
 * Part 2 §13 · API-RT-03 (add-service-eligibility task 3.15): an eligibility set changed at a branch — the
 * staff app refetches the matrix and the employee's rows. Ids only: the branch (the envelope lifts it) and the
 * employees whose rows changed; no service, name or date. The room is `branch:<branch_id>`.
 */
export const eligibilityChanged = defineRealtimeEvent({
  name: 'eligibility.changed',
  payload: z.strictObject({ branch_id: z.uuid(), employee_ids: z.array(z.uuid()) }),
  entity: null,
});

/**
 * Part 5 §15 · P5-RULE-19 (add-payroll-runs D8): a payroll run was created, calculated or cancelled. Ids,
 * status and the period only — no amount: the client refetches the authorised resource.
 */
export const payrollRunUpdated = defineRealtimeEvent({
  name: 'payroll.run_updated',
  payload: z.strictObject({
    run_id: z.uuid(),
    status: codeOf(PayrollRunStatus),
    period_start: wireDate,
    period_end: wireDate,
  }),
  entity: { type: 'payroll_runs', id_member: 'run_id' },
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

/**
 * Part 8 §15 · add-notifications-inbox D11: the bell of one user changed. One event per user, to the room
 * `user:<id>` (`rooms` of the DomainEvent, never in the payload); counts and ids only, no text.
 */
export const notificationCreated = defineRealtimeEvent({
  name: 'notification.created',
  payload: z.strictObject({
    notification_id: z.uuid(),
    type_code: z.string().regex(NOTIFICATION_TYPE_CODE_PATTERN),
    category: codeOf(NotificationCategory),
    unread_count: z.int().min(0),
    toast: z.boolean(),
  }),
  entity: null,
});

export const notificationUpdated = defineRealtimeEvent({
  name: 'notification.updated',
  payload: z.strictObject({
    notification_id: z.uuid(),
    action: z.enum(['read', 'deleted']),
    unread_count: z.int().min(0),
  }),
  entity: null,
});

export const notificationReadAll = defineRealtimeEvent({
  name: 'notification.read_all',
  payload: z.strictObject({ unread_count: z.int().min(0) }),
  entity: null,
});

/** `reason` of `session.updated` (Part 1 §11). */
export const SESSION_UPDATE_REASONS = [
  'flag_changed',
  'role_changed',
  'scope_changed',
  'settings_changed',
] as const;
export type SessionUpdateReason = (typeof SESSION_UPDATE_REASONS)[number];

/** `change` of `sale.updated` (Part 4 §10) — a closed list, not an amount. */
export const SALE_CHANGES = ['customer', 'discount', 'lines', 'payments'] as const;

// The members every Part 4 event also carries: the two the envelope lifts out of `data` (design D3 · D9).
const lifted = {
  branch_id: z.uuid(),
  actor_user_id: z.uuid().nullable(),
};

/** Part 4 §10 · P4.PAY.03: a payment was voided — to `branch:` and the performer; not coalesced. */
export const paymentVoided = defineRealtimeEvent({
  name: 'payment.voided',
  payload: z.strictObject({ payment_id: z.uuid(), sale_id: z.uuid(), ...lifted }),
  entity: { type: 'payments', id_member: 'payment_id' },
});

/** Part 4 §10 · P4.VIS.06, P4.SAL.11. */
export const saleCancelled = defineRealtimeEvent({
  name: 'sale.cancelled',
  payload: z.strictObject({ sale_id: z.uuid(), visit_id: z.uuid().optional(), ...lifted }),
  entity: { type: 'sales', id_member: 'sale_id' },
  family: 'visit_sale',
});

/** Part 4 §10 · P4.SAL.10 — ids, the receipt number and the business date; never an amount. */
export const saleFinished = defineRealtimeEvent({
  name: 'sale.finished',
  payload: z.strictObject({
    sale_id: z.uuid(),
    visit_id: z.uuid().optional(),
    receipt_number: z.string().regex(RECEIPT_NUMBER_PATTERN),
    business_date: wireDate,
    finished_by_user_id: z.uuid(),
    ...lifted,
  }),
  entity: { type: 'sales', id_member: 'sale_id' },
  family: 'visit_sale',
});

/** Part 4 §10 — lines, discount, payments, collector, void, customer correction. */
export const saleUpdated = defineRealtimeEvent({
  name: 'sale.updated',
  payload: z.strictObject({
    sale_id: z.uuid(),
    visit_id: z.uuid().optional(),
    change: z.enum(SALE_CHANGES),
    ...lifted,
  }),
  entity: { type: 'sales', id_member: 'sale_id' },
  family: 'visit_sale',
});

/**
 * Part 2 §13 · API-RT-03 · add-schedule-patterns task 5.9: a pattern save, a generation, a roster write or a branch
 * closure changed the shifts of the range `dates = [from, to]` (business dates, both ends counted). Ids and
 * dates only. `branch_id` is lifted into the envelope (null when the write touched several branches);
 * `employee_id` is absent in a closure copy.
 */
export const scheduleChanged = defineRealtimeEvent({
  name: 'schedule.changed',
  payload: z.strictObject({
    branch_id: z.uuid().optional(),
    employee_id: z.uuid().optional(),
    dates: z.array(wireDate).length(2),
  }),
  entity: { type: 'employees', id_member: 'employee_id' },
});

/** Part 1 §11 · D-AUTH-05: the session ended; the sockets of that session are closed after it. */
export const sessionRevoked = defineRealtimeEvent({
  name: 'session.revoked',
  payload: z.strictObject({ session_id: z.uuid(), revoke_reason: codeOf(RevokeReason) }),
  entity: null,
});

/** Part 1 §11 · D-ROLE-06: the user's roles, scope or flags changed — the app loads `/me` again. */
export const sessionUpdatedEvent = defineRealtimeEvent({
  name: 'session.updated',
  payload: z.strictObject({ reason: z.enum(SESSION_UPDATE_REASONS) }),
  entity: null,
});

/**
 * Part 6 §11 · API-RT-02 · ADR-008 (add-purchases task 5.2): a purchase was posted — the screens of every branch of
 * its lines refetch the purchase, the waiting list and the product page. Ids only: no amount, supplier, product or
 * person (RT-11 = B). The rooms are `branch:<id>` of each line branch (`rooms` of the DomainEvent).
 */
export const stockPurchasePosted = defineRealtimeEvent({
  name: 'stock.purchase_posted',
  payload: z.strictObject({ purchase_id: z.uuid(), branch_ids: z.array(z.uuid()) }),
  entity: { type: 'purchases', id_member: 'purchase_id' },
});

/**
 * Part 1 §11 · API-RT-03 (add-settings-store task 3.13): a setting changed — the staff app reads its settings
 * again. `key` is a key of `settings.json` (a closed list, never a value), `branch_id` the branch of an
 * override and null for the company value; the envelope lifts `branch_id`. No entity. The room is `company`.
 */
export const settingsChanged = defineRealtimeEvent({
  name: 'settings.changed',
  payload: z.strictObject({
    key: z.enum(SETTING_KEYS),
    branch_id: z.uuid().nullable(),
  }),
  entity: null,
});

const visitStatusEvent = (name: string, status: number) =>
  defineRealtimeEvent({
    name,
    payload: z.strictObject({
      visit_id: z.uuid(),
      sale_id: z.uuid(),
      status: z.literal(status),
      ...lifted,
    }),
    entity: { type: 'visits', id_member: 'visit_id' },
    family: 'visit_sale',
  });

/** Part 4 §10 · P4.VIS.05: status 2 COMPLETED. */
export const visitCompleted = visitStatusEvent('visit.completed', VisitStatus.COMPLETED);
/** Part 4 §10 · P4.SAL.10: status 3 FINISHED. */
export const visitFinished = visitStatusEvent('visit.finished', VisitStatus.FINISHED);
/** Part 4 §10 · P4.VIS.06: status 0 INCOMPLETE. */
export const visitIncomplete = visitStatusEvent('visit.incomplete', VisitStatus.INCOMPLETE);

/** Part 4 §10 · P4.VIS.03 — `proxy_reason` 1 or 2, null for an own START. */
export const visitStarted = defineRealtimeEvent({
  name: 'visit.started',
  payload: z.strictObject({
    visit_id: z.uuid(),
    sale_id: z.uuid(),
    performed_by_employee_id: z.uuid(),
    booking_id: z.uuid().optional(),
    started_at: wireDateTime,
    is_late_entry: z.boolean(),
    proxy_reason: codeOf(ProxyReason).nullable(),
    ...lifted,
  }),
  entity: { type: 'visits', id_member: 'visit_id' },
  family: 'visit_sale',
});

/**
 * add-staff-booking task 4.6 · design D7 — a staff booking was created (P3.BKG.04): to `branch:` and the booked barber's
 * `user:` room. `data` is ids, instants and codes only (API-RT-02 · RT-11 = B): no amount, no customer name.
 */
export const bookingCreated = defineRealtimeEvent({
  name: 'booking.created',
  payload: z.strictObject({
    booking_id: z.uuid(),
    booked_employee_id: z.uuid(),
    starts_at: wireDateTime,
    ends_at: wireDateTime,
    status: codeOf(BookingStatus),
    channel: codeOf(BookingChannel),
    location_type: codeOf(LocationType),
    ...lifted,
  }),
  entity: { type: 'bookings', id_member: 'booking_id' },
});

/**
 * add-staff-booking task 4.6 — a booking's details changed (P3.BKG.06): the same members as `booking.created`.
 * One entry shared with `add-booking-reschedule-cancel` (`previous_employee_id?` / `previous_starts_at?`) and
 * `add-booking-visit-start`, which fit their members into it.
 */
export const bookingUpdated = defineRealtimeEvent({
  name: 'booking.updated',
  payload: z.strictObject({
    booking_id: z.uuid(),
    booked_employee_id: z.uuid(),
    starts_at: wireDateTime,
    ends_at: wireDateTime,
    status: codeOf(BookingStatus),
    channel: codeOf(BookingChannel),
    location_type: codeOf(LocationType),
    previous_employee_id: z.uuid().optional(),
    previous_starts_at: wireDateTime.optional(),
    ...lifted,
  }),
  entity: { type: 'bookings', id_member: 'booking_id' },
});

/**
 * add-booking-noshow task 1.5 · design D4 — the no-show alarm of a BOOKED booking is due (P3-RULE-08 · D-BKG-17): to the
 * `user:` rooms of the recipients only (the top-level `rooms` of the domain event, never in `data` — API-RT-02).
 * `data` is ids, instants and a count; no `customer_name` (RT-11 = B — a payload with it is not sent) and no amount.
 * `branch_id` is the member the envelope lifts; `actor_user_id` is null (a job).
 */
export const bookingNoshowAlarm = defineRealtimeEvent({
  name: 'booking.noshow_alarm',
  payload: z.strictObject({
    booking_id: z.uuid(),
    starts_at: wireDateTime,
    auto_cancel_at: wireDateTime,
    snoozes_left: z.int().min(0).max(4),
    ...lifted,
  }),
  entity: { type: 'bookings', id_member: 'booking_id' },
});

/**
 * add-booking-noshow task 1.5 · design D6 — an alarm was snoozed (P3.BKG.10): the same rooms as the alarm. `next_alarm_at`
 * is an instant, or null when no re-alarm fits before the auto-cancel (NS-1 ★); `by_user_id` is who snoozed.
 */
export const bookingNoshowSnoozed = defineRealtimeEvent({
  name: 'booking.noshow_snoozed',
  payload: z.strictObject({
    booking_id: z.uuid(),
    snoozes_left: z.int().min(0).max(3),
    next_alarm_at: wireDateTime.nullable(),
    by_user_id: z.uuid(),
    ...lifted,
  }),
  entity: { type: 'bookings', id_member: 'booking_id' },
});

/** add-leave-requests design D9 · task 4.5 — the data of the three leave events (ids, status and dates only; the
 * decision note and the reason stay out — RT-11 = B). */
const leavePayload = z.strictObject({
  leave_id: z.uuid(),
  employee_id: z.uuid(),
  status: codeOf(LeaveStatus),
  start_date: wireDate,
  end_date: wireDate,
});

/** A leave was cancelled (P2.LV.06). */
export const leaveCancelled = defineRealtimeEvent({
  name: 'leave.cancelled',
  payload: leavePayload,
  entity: { type: 'leaves', id_member: 'leave_id' },
});

/** A leave was approved or rejected (P2.LV.07 / 08). */
export const leaveDecided = defineRealtimeEvent({
  name: 'leave.decided',
  payload: leavePayload,
  entity: { type: 'leaves', id_member: 'leave_id' },
});

/** A leave was requested or edited (P2.LV.03 / 05). */
export const leaveRequested = defineRealtimeEvent({
  name: 'leave.requested',
  payload: leavePayload,
  entity: { type: 'leaves', id_member: 'leave_id' },
});

/** `source` of `stock.changed` (Part 6 §11 · design D5 step 6): the kind of the call's first movement. */
export const STOCK_CHANGE_SOURCES = [
  'usage',
  'adjustment',
  'sale',
  'refund',
  'purchase',
  'transfer',
  'count',
] as const;

/**
 * add-stock-levels-usage task 5.6 · Part 6 §11 · API-RT-02 / 03 (design D5 step 6): a stock write changed the
 * quantities of a branch — the levels, the movements and the product picker of that branch are read again. Ids
 * and the source only: no product, branch or person name, no note, no amount (owner RT-11 = B). The room is
 * `branch:<branch_id>`.
 */
export const stockChanged = defineRealtimeEvent({
  name: 'stock.changed',
  payload: z.strictObject({
    branch_id: z.uuid(),
    product_ids: z.array(z.uuid()),
    source: z.enum(STOCK_CHANGE_SOURCES),
  }),
  entity: null,
});

/**
 * add-stock-levels-usage task 5.6 · Part 6 §11 (design D6 · D12): a row crossed to low stock. Ids and the two
 * counts only. The rooms are `branch:<branch_id>` and the `user:` room of each recipient (the same set as the
 * notification — P6-RULE-04).
 */
export const stockLow = defineRealtimeEvent({
  name: 'stock.low',
  payload: z.strictObject({
    branch_id: z.uuid(),
    product_id: z.uuid(),
    quantity_on_hand: z.int(),
    threshold: z.int(),
  }),
  entity: { type: 'products', id_member: 'product_id' },
});

/**
 * add-stock-counts task 5.2 · Part 6 §11 · API-RT-02 / 03 (design D12): a count was started, entered, added to,
 * posted or cancelled — the phones counting together refetch it. Ids, the status and the two progress numbers
 * only: no expected quantity, no name, no note (owner RT-11 = B). The room is `branch:<the count's branch>`.
 */
export const stockCountUpdated = defineRealtimeEvent({
  name: 'stock.count_updated',
  payload: z.strictObject({
    count_id: z.uuid(),
    status: codeOf(StockCountStatus),
    counted: z.int().min(0),
    total: z.int().min(0),
  }),
  entity: { type: 'stock_counts', id_member: 'count_id' },
});

/**
 * add-stock-transfers task 5.2 · Part 6 §11 · API-RT-01 / 02 / 03 (design D10): a transfer was sent — the screens of
 * both branches refetch it and the receiver's Today shows the card. Ids, the receiver type and the line count only: no
 * product, branch or person name, no note, no amount (owner RT-11 = B). The rooms are `branch:<from>`, `branch:<to>`
 * and the `user:` room of each receiver.
 */
export const stockTransferSent = defineRealtimeEvent({
  name: 'stock.transfer_sent',
  payload: z.strictObject({
    transfer_id: z.uuid(),
    from_branch_id: z.uuid(),
    to_branch_id: z.uuid(),
    receiver_type: codeOf(ReceiverType),
    receiver_employee_id: z.uuid().nullable(),
    line_count: z.int().min(1),
  }),
  entity: { type: 'stock_transfers', id_member: 'transfer_id' },
});

/**
 * add-stock-transfers task 5.2 · Part 6 §11 (design D10): a transfer was received — both branches refetch it. Ids
 * and the two counts in pieces (short, over); no amount, no reason. The rooms are `branch:<from>` and `branch:<to>`.
 */
export const stockTransferReceived = defineRealtimeEvent({
  name: 'stock.transfer_received',
  payload: z.strictObject({
    transfer_id: z.uuid(),
    short: z.int().min(0),
    over: z.int().min(0),
  }),
  entity: { type: 'stock_transfers', id_member: 'transfer_id' },
});

/** The catalogue, in alphabetical order of the event names. */
export const REALTIME_EVENTS = [
  attendanceClocked,
  bookingCreated,
  bookingNoshowAlarm,
  bookingNoshowSnoozed,
  bookingUpdated,
  cashOutCreated,
  cashOutUpdated,
  cashReturnCancelled,
  cashReturnCreated,
  catalogueChanged,
  eligibilityChanged,
  expenseUpdated,
  exportReady,
  importUpdated,
  incomeUpdated,
  leaveCancelled,
  leaveDecided,
  leaveRequested,
  notificationCreated,
  notificationReadAll,
  notificationUpdated,
  paymentVoided,
  payrollRunUpdated,
  receivableChanged,
  saleCancelled,
  saleFinished,
  saleUpdated,
  scheduleChanged,
  sessionRevoked,
  sessionUpdatedEvent,
  settingsChanged,
  stockChanged,
  stockCountUpdated,
  stockLow,
  stockPurchasePosted,
  stockTransferReceived,
  stockTransferSent,
  visitCompleted,
  visitFinished,
  visitIncomplete,
  visitStarted,
] as const;

export type RealtimeEventName = (typeof REALTIME_EVENTS)[number]['name'];

/** Every name of the catalogue. */
export const REALTIME_EVENT_NAMES: readonly RealtimeEventName[] = REALTIME_EVENTS.map(
  (event) => event.name,
);
