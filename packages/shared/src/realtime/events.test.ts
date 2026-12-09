/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  CashOutAccountingType,
  CashOutState,
  EmployeeReceivableStatus,
} from '../constants/status.js';
import { PERMISSIONS } from '../permissions/catalogue.js';
import { buildEnvelope } from './envelope.js';
import {
  CATALOGUE_ENTITIES,
  ATTENDANCE_CLOCK_ACTIONS,
  REALTIME_EVENT_NAMES,
  REALTIME_EVENTS,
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
  SESSION_UPDATE_REASONS,
  STOCK_CHANGE_SOURCES,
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
} from './events.js';
import { moneyMember, moneyMembersOf, openStringMembers } from './guards.js';

// add-expenses-incomes task 1.8 — spec "Changes are announced to the right rooms without an amount"
// (API-RT-02 · P7 §11 · P7-RULE-19): the two entries are in the catalogue, strict, entity-named, and no
// member is an amount or a text.
const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const ID = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';

describe('realtime catalogue — finance entries', () => {
  it('holds the finance entries and those of add-realtime-gateway, in alphabetical order', () => {
    expect(REALTIME_EVENT_NAMES).toStrictEqual([
      'attendance.clocked',
      'booking.created',
      'booking.noshow_alarm',
      'booking.noshow_snoozed',
      'booking.updated',
      'cash_out.created',
      'cash_out.updated',
      'cash_return.cancelled',
      'cash_return.created',
      'catalogue.changed',
      'eligibility.changed',
      'expense.updated',
      'export.ready',
      'import.updated',
      'income.updated',
      'leave.cancelled',
      'leave.decided',
      'leave.requested',
      'notification.created',
      'notification.read_all',
      'notification.updated',
      'payment.voided',
      'payroll.run_updated',
      'receivable.changed',
      'sale.cancelled',
      'sale.finished',
      'sale.updated',
      'schedule.changed',
      'session.revoked',
      'session.updated',
      'settings.changed',
      'stock.changed',
      'stock.count_updated',
      'stock.low',
      'stock.purchase_posted',
      'stock.transfer_received',
      'stock.transfer_sent',
      'visit.completed',
      'visit.finished',
      'visit.incomplete',
      'visit.started',
    ]);
    expect([...REALTIME_EVENT_NAMES]).toStrictEqual([...REALTIME_EVENT_NAMES].sort());
  });

  it('names the entity of each entry', () => {
    expect(expenseUpdated.entity).toStrictEqual({ type: 'expenses', id_member: 'expense_id' });
    expect(incomeUpdated.entity).toStrictEqual({ type: 'manual_incomes', id_member: 'income_id' });
  });

  it('accepts the payloads of the spec, a company-wide row included', () => {
    const expense = { expense_id: ID, branch_id: B3, status: 1, source: 1, change: 'created' };
    expect(expenseUpdated.payload.safeParse(expense).success).toBe(true);
    expect(expenseUpdated.payload.safeParse({ ...expense, branch_id: null }).success).toBe(true);
    const income = {
      income_id: ID,
      branch_id: null,
      status: 1,
      in_drawer: false,
      change: 'edited',
    };
    expect(incomeUpdated.payload.safeParse(income).success).toBe(true);
  });

  it('refuses an undeclared member, an amount, a text and a change outside the list', () => {
    const expense = { expense_id: ID, branch_id: B3, status: 2, source: 4, change: 'approved' };
    expect(expenseUpdated.payload.safeParse({ ...expense, amount: 150000 }).success).toBe(false);
    expect(expenseUpdated.payload.safeParse({ ...expense, description: 'x' }).success).toBe(false);
    expect(expenseUpdated.payload.safeParse({ ...expense, change: 'attached' }).success).toBe(
      false,
    );
    expect(expenseUpdated.payload.safeParse({ ...expense, source: 7 }).success).toBe(false);
    expect(expenseUpdated.payload.safeParse({ ...expense, status: 0 }).success).toBe(false);
  });

  // add-data-import task 1.6 - P8-RULE-07: `import.updated` names the job and its status, nothing else.
  it('import.updated carries { import_id, status } for the import_jobs entity and nothing more', () => {
    expect(importUpdated.entity).toStrictEqual({ type: 'import_jobs', id_member: 'import_id' });
    expect(Object.keys(importUpdated.payload.shape)).toStrictEqual(['import_id', 'status']);
    expect(importUpdated.payload.safeParse({ import_id: ID, status: 2 }).success).toBe(true);
    expect(importUpdated.payload.safeParse({ import_id: ID, status: 5 }).success).toBe(false);
    expect(
      importUpdated.payload.safeParse({ import_id: ID, status: 2, file_name: 'a.csv' }).success,
    ).toBe(false);
  });

  it('export.ready carries { export_id, status, file_name, error_code? } for the exports entity', () => {
    expect(exportReady.entity).toStrictEqual({ type: 'exports', id_member: 'export_id' });
    expect(Object.keys(exportReady.payload.shape)).toStrictEqual([
      'export_id',
      'status',
      'file_name',
      'error_code',
    ]);
    const done = {
      export_id: ID,
      status: 'completed',
      file_name: 'point-bookings-2026-10-01_2026-10-05.csv',
    };
    expect(exportReady.payload.safeParse(done).success).toBe(true);
    const failed = { ...done, status: 'failed', error_code: 'export_too_large' };
    expect(exportReady.payload.safeParse(failed).success).toBe(true);
    expect(exportReady.payload.safeParse({ ...done, status: 'running' }).success).toBe(false);
    expect(exportReady.payload.safeParse({ ...failed, error_code: 'Boom: stack' }).success).toBe(
      false,
    );
    expect(exportReady.payload.safeParse({ ...done, file_name: 'my secret.csv' }).success).toBe(
      false,
    );
    expect(exportReady.payload.safeParse({ ...done, message: 'text' }).success).toBe(false);
  });

  // The two member rules of API-RT-02 over the whole catalogue (task 1.3 replaced the name-regex check that
  // stood here: `reason` and `revoke_reason` are closed lists, `receipt_number` a pattern).
  it('has no money member and no open string member in any entry', () => {
    for (const event of REALTIME_EVENTS) {
      expect(moneyMembersOf(event.payload), event.name).toStrictEqual([]);
      expect(openStringMembers(event.payload), event.name).toStrictEqual([]);
    }
  });
});

// add-expenses-incomes task 1.8 — spec "Approvers are told of a pending entry and the requester of the
// decision" (D-NTF-01 – 03 · P7 §11): the four catalogue rows.
const shared = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const rows = z
  .array(
    z.looseObject({
      code: z.string(),
      category: z.number(),
      mandatory: z.boolean(),
      recipient_rule: z.number(),
      related_code: z.string().optional(),
      template_key: z.string(),
      link_pattern: z.string().nullable(),
      toast: z.boolean(),
      emitted_by: z.string(),
    }),
  )
  .parse(JSON.parse(readFileSync(join(shared, 'definitions/notifications.json'), 'utf8')));

describe('notifications.json — expense and income rows', () => {
  const byCode = (code: string) => rows.find((row) => row.code === code);

  it('holds the four types: category 3, not mandatory, no toast', () => {
    for (const code of ['expense.pending', 'expense.decided', 'income.pending', 'income.decided']) {
      expect(byCode(code)).toMatchObject({
        category: 3,
        mandatory: false,
        toast: false,
        template_key: `notification.${code}`,
      });
    }
  });

  it('pending is rule 2 with the approve code, decided is rule 3', () => {
    expect(byCode('expense.pending')).toMatchObject({
      recipient_rule: 2,
      related_code: 'expense.approve',
    });
    expect(byCode('income.pending')).toMatchObject({
      recipient_rule: 2,
      related_code: 'income.approve',
    });
    expect(byCode('expense.decided')?.recipient_rule).toBe(3);
    expect(byCode('income.decided')?.recipient_rule).toBe(3);
  });

  it('links to the detail screens', () => {
    expect(byCode('expense.pending')?.link_pattern).toBe('/finance/expenses/{expense_id}');
    expect(byCode('expense.decided')?.link_pattern).toBe('/finance/expenses/{expense_id}');
    expect(byCode('income.pending')?.link_pattern).toBe('/finance/incomes/{income_id}');
    expect(byCode('income.decided')?.link_pattern).toBe('/finance/incomes/{income_id}');
  });

  it('names a related code that is in the permission catalogue, and who emits it', () => {
    const codes = new Set<string>(PERMISSIONS.map((entry) => entry.code));
    // Only the finance rows; other changes add their own rows (receivable.issued is Part 5).
    for (const row of rows.filter((r) => /^(expense|income)\./.test(r.code))) {
      if (row.related_code !== undefined) expect(codes.has(row.related_code)).toBe(true);
      expect(row.emitted_by.startsWith('Part 7 · P7.')).toBe(true);
    }
  });
});

// add-receivables task 1.5 — spec "`receivable.changed` goes to the employee and the payroll holders"
// (API-RT-02 · ADR-008): the row of the catalogue and its payload without an amount.

const RECEIVABLE_ID = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';

describe('add-receivables · the receivable.changed catalogue row (task 1.5)', () => {
  it('is registered once, with the employee_receivables entity', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'receivable.changed')).toHaveLength(1);
    expect(receivableChanged.entity).toStrictEqual({
      type: 'employee_receivables',
      id_member: 'receivable_id',
    });
  });

  it('accepts { receivable_id, employee_id, status } and nothing else', () => {
    const payload = {
      receivable_id: RECEIVABLE_ID,
      employee_id: RECEIVABLE_ID,
      status: EmployeeReceivableStatus.ACTIVE,
    };
    expect(receivableChanged.payload.safeParse(payload).success).toBe(true);
    expect(receivableChanged.payload.safeParse({ ...payload, balance_amount: 1 }).success).toBe(
      false,
    );
    expect(receivableChanged.payload.safeParse({ ...payload, reason: 'Rent' }).success).toBe(false);
    expect(receivableChanged.payload.safeParse({ ...payload, status: 3 }).success).toBe(false);
  });

  it('has no _amount member: no member of the payload is a money member', () => {
    const names = Object.keys(receivableChanged.payload.shape);
    expect(names).toStrictEqual(['receivable_id', 'employee_id', 'status']);
    for (const name of names) expect(moneyMember(name, 1)).toBe(false);
    expect(names.some((name) => name.endsWith('_amount'))).toBe(false);
  });
});

// add-notifications-inbox task 1.4 — the three bell events (design D11): counts and ids only, no text,
// no amount member, and no recipient room inside the payload.
describe('add-notifications-inbox · the notification events (task 1.4)', () => {
  const entries = [notificationCreated, notificationUpdated, notificationReadAll];

  it('are registered once each', () => {
    for (const entry of entries) {
      expect(REALTIME_EVENTS.filter((item) => item.name === entry.name)).toHaveLength(1);
    }
  });

  it('accept the locked payloads and nothing else', () => {
    const created = {
      notification_id: ID,
      type_code: 'booking.new',
      category: 1,
      unread_count: 3,
      toast: true,
    };
    expect(notificationCreated.payload.safeParse(created).success).toBe(true);
    expect(notificationCreated.payload.safeParse({ ...created, text: 'New booking' }).success).toBe(
      false,
    );
    const updated = { notification_id: ID, action: 'read', unread_count: 2 };
    expect(notificationUpdated.payload.safeParse(updated).success).toBe(true);
    expect(notificationUpdated.payload.safeParse({ ...updated, action: 'moved' }).success).toBe(
      false,
    );
    expect(notificationReadAll.payload.safeParse({ unread_count: 0 }).success).toBe(true);
    expect(notificationReadAll.payload.safeParse({ unread_count: 0, rooms: [] }).success).toBe(
      false,
    );
  });

  it('name no member like an amount and carry no text', () => {
    for (const entry of entries) {
      for (const name of Object.keys(entry.payload.shape)) {
        expect(moneyMember(name, 1)).toBe(false);
        expect(['text', 'title', 'body', 'message']).not.toContain(name);
      }
    }
  });
});

// add-cash-outs-returns task 2.3 — spec "Cash-out events reach the branch rooms after commit and carry no amounts"
// (API-RT-02 · P7 §11): four names in the catalogue, payloads exactly as the spec gives them, no money member.
describe('add-cash-outs-returns · the cash-out catalogue rows (task 2.3)', () => {
  const cashOut = {
    cash_out_id: ID,
    branch_id: ID,
    business_date: '2026-10-05',
    accounting_type: CashOutAccountingType.EXPENSE,
    state: CashOutState.DONE,
  };
  const cashReturn = {
    cash_return_id: ID,
    cash_out_id: ID,
    branch_id: ID,
    business_date: '2026-10-06',
  };

  it('registers the four names and expense.updated once each', () => {
    for (const name of [
      'cash_out.created',
      'cash_out.updated',
      'cash_return.created',
      'cash_return.cancelled',
      'expense.updated',
    ])
      expect(REALTIME_EVENTS.filter((entry) => entry.name === name)).toHaveLength(1);
  });

  it('keeps the catalogue in alphabetical order', () => {
    const names = REALTIME_EVENTS.map((entry) => entry.name);
    expect(names).toStrictEqual([...names].sort());
  });

  it('cash_out.created and .updated carry { cash_out_id, branch_id, business_date, accounting_type, state }', () => {
    for (const event of [cashOutCreated, cashOutUpdated]) {
      expect(Object.keys(event.payload.shape)).toStrictEqual([
        'cash_out_id',
        'branch_id',
        'business_date',
        'accounting_type',
        'state',
      ]);
      expect(event.payload.safeParse(cashOut).success).toBe(true);
      expect(event.payload.safeParse({ ...cashOut, amount: 3_500 }).success).toBe(false);
      expect(event.payload.safeParse({ ...cashOut, note: 'Rent' }).success).toBe(false);
      expect(event.payload.safeParse({ ...cashOut, state: 'open' }).success).toBe(false);
      expect(event.entity).toStrictEqual({ type: 'cash_outs', id_member: 'cash_out_id' });
    }
  });

  it('cash_return.created and .cancelled carry { cash_return_id, cash_out_id, branch_id, business_date }', () => {
    for (const event of [cashReturnCreated, cashReturnCancelled]) {
      expect(event.payload.safeParse(cashReturn).success).toBe(true);
      expect(event.payload.safeParse({ ...cashReturn, amount: 20_000 }).success).toBe(false);
      expect(event.entity).toStrictEqual({ type: 'cash_returns', id_member: 'cash_return_id' });
    }
  });

  it('no payload member is a money member', () => {
    for (const event of [
      cashOutCreated,
      cashOutUpdated,
      cashReturnCreated,
      cashReturnCancelled,
      expenseUpdated,
    ])
      for (const [name, member] of Object.entries(event.payload.shape))
        // A string member (an enum such as `change`) is not money; only a number can be.
        expect(moneyMember(name, member instanceof z.ZodNumber ? 1 : 'x')).toBe(false);
  });
});

// add-realtime-gateway task 1.4 — scenarios "The ten entries" and "A reason outside the list": the ten
// names of the change, each strict, with its entity (null for `session.*`) and no member that fails the
// two member rules.
const VISIT = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a01';
const SALE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a02';
const PAYMENT = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a03';
const KO_AUNG_USER = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a04';
const EMPLOYEE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a05';
const lifted = { branch_id: B3, actor_user_id: KO_AUNG_USER };

const GATEWAY_ENTRIES = {
  'payment.voided': {
    payload: { payment_id: PAYMENT, sale_id: SALE, ...lifted },
    entity: 'payments',
  },
  'sale.cancelled': { payload: { sale_id: SALE, ...lifted }, entity: 'sales' },
  'sale.finished': {
    payload: {
      sale_id: SALE,
      visit_id: VISIT,
      receipt_number: 'B3-2026-OCT-00001',
      business_date: '2026-10-05',
      finished_by_user_id: KO_AUNG_USER,
      ...lifted,
    },
    entity: 'sales',
  },
  'sale.updated': { payload: { sale_id: SALE, change: 'lines', ...lifted }, entity: 'sales' },
  'session.revoked': { payload: { session_id: SALE, revoke_reason: 1 }, entity: null },
  'session.updated': { payload: { reason: 'role_changed' }, entity: null },
  'visit.completed': {
    payload: { visit_id: VISIT, sale_id: SALE, status: 2, ...lifted },
    entity: 'visits',
  },
  'visit.finished': {
    payload: { visit_id: VISIT, sale_id: SALE, status: 3, ...lifted },
    entity: 'visits',
  },
  'visit.incomplete': {
    payload: { visit_id: VISIT, sale_id: SALE, status: 0, ...lifted },
    entity: 'visits',
  },
  'visit.started': {
    payload: {
      visit_id: VISIT,
      sale_id: SALE,
      performed_by_employee_id: EMPLOYEE,
      started_at: '2026-10-05T10:05:00+06:30',
      is_late_entry: false,
      proxy_reason: null,
      ...lifted,
    },
    entity: 'visits',
  },
} as const;

const entryOf = (name: string) => REALTIME_EVENTS.find((entry) => entry.name === name);

describe('add-realtime-gateway · the ten entries (task 1.4)', () => {
  it.each(Object.entries(GATEWAY_ENTRIES))(
    '%s: accepts its payload, refuses a note',
    (name, spec) => {
      const entry = entryOf(name);
      expect(entry).toBeDefined();
      expect(entry?.payload.safeParse(spec.payload).success).toBe(true);
      expect(entry?.payload.safeParse({ ...spec.payload, note: 'customer late' }).success).toBe(
        false,
      );
      expect(entry?.entity?.type ?? null).toBe(spec.entity);
    },
  );

  it('refuses a reason outside the list: password_changed', () => {
    expect(sessionUpdatedEvent.payload.safeParse({ reason: 'password_changed' }).success).toBe(
      false,
    );
    for (const reason of SESSION_UPDATE_REASONS) {
      expect(sessionUpdatedEvent.payload.safeParse({ reason }).success).toBe(true);
    }
  });

  it('keeps the revoke reason to 1 – 4 and the visit status to its own code', () => {
    expect(sessionRevoked.payload.safeParse({ session_id: SALE, revoke_reason: 4 }).success).toBe(
      true,
    );
    expect(sessionRevoked.payload.safeParse({ session_id: SALE, revoke_reason: 5 }).success).toBe(
      false,
    );
    const completed = GATEWAY_ENTRIES['visit.completed'].payload;
    expect(visitCompleted.payload.safeParse({ ...completed, status: 3 }).success).toBe(false);
    expect(visitFinished.payload.safeParse({ ...completed, status: 3 }).success).toBe(true);
    expect(visitIncomplete.payload.safeParse({ ...completed, status: 0 }).success).toBe(true);
  });

  it('accepts visit.started with a proxy reason 1 or 2 and a booking, and refuses 3', () => {
    const started = GATEWAY_ENTRIES['visit.started'].payload;
    const booking = { ...started, booking_id: SALE };
    expect(visitStarted.payload.safeParse({ ...booking, proxy_reason: 1 }).success).toBe(true);
    expect(visitStarted.payload.safeParse({ ...booking, proxy_reason: 2 }).success).toBe(true);
    expect(visitStarted.payload.safeParse({ ...booking, proxy_reason: 3 }).success).toBe(false);
  });

  it('refuses an amount and a name inside the Part 4 entries', () => {
    const finished = GATEWAY_ENTRIES['sale.finished'].payload;
    expect(saleFinished.payload.safeParse({ ...finished, paid_amount: 10000 }).success).toBe(false);
    expect(saleFinished.payload.safeParse({ ...finished, receipt_number: 'Ma Hnin' }).success).toBe(
      false,
    );
    expect(saleUpdated.payload.safeParse({ ...finished, change: 'refund' }).success).toBe(false);
  });

  it('puts the visit and sale events — not payment.voided and not session.* — in the coalescing family', () => {
    const family = REALTIME_EVENTS.filter((entry) => 'family' in entry).map((entry) => entry.name);
    expect(family).toStrictEqual([
      'sale.cancelled',
      'sale.finished',
      'sale.updated',
      'visit.completed',
      'visit.finished',
      'visit.incomplete',
      'visit.started',
    ]);
    expect(paymentVoided.family).toBeUndefined();
  });

  it('refuses an event name outside the catalogue', () => {
    expect(entryOf('visit.rolled_back')).toBeUndefined();
  });
});

// add-staff-booking task 4.6 (tests first) — "A created booking is announced after commit" (D-BKG-23 · API-RT-02 ·
// RT-11 = B · design D7): `booking.created` and `booking.updated` carry ids, instants and codes only, for the entity
// `bookings` / `booking_id`; the payloads of the create (3.14) and the details edit (4.3) pass.
describe('realtime catalogue — booking entries', () => {
  const booking = {
    booking_id: ID,
    branch_id: B3,
    booked_employee_id: ID,
    starts_at: '2026-10-05T14:00:00+06:30',
    ends_at: '2026-10-05T14:30:00+06:30',
    status: 1,
    channel: 2,
    location_type: 1,
    actor_user_id: ID,
  };

  it('names the entity and accepts the payloads of the create and the edit', () => {
    for (const entry of [bookingCreated, bookingUpdated]) {
      expect(entry.entity).toStrictEqual({ type: 'bookings', id_member: 'booking_id' });
      expect(entry.payload.safeParse(booking).success).toBe(true);
      expect(entry.payload.safeParse({ ...booking, actor_user_id: null }).success).toBe(true);
    }
  });

  // add-booking-reschedule-cancel task 2.8 · design D11 — a reschedule names the barber and the time it left.
  it('accepts the previous barber and time on booking.updated only', () => {
    const moved = { ...booking, previous_employee_id: ID, previous_starts_at: booking.starts_at };
    expect(bookingUpdated.payload.safeParse(moved).success).toBe(true);
    expect(bookingCreated.payload.safeParse(moved).success).toBe(false);
    expect(bookingUpdated.payload.safeParse({ ...moved, previous_starts_at: 'x' }).success).toBe(
      false,
    );
  });

  it('refuses a money member, a name, a free text and a code outside the lists', () => {
    for (const entry of [bookingCreated, bookingUpdated]) {
      expect(entry.payload.safeParse({ ...booking, total_amount: 10000 }).success).toBe(false);
      expect(entry.payload.safeParse({ ...booking, customer_name: 'Ma Su' }).success).toBe(false);
      expect(entry.payload.safeParse({ ...booking, status: 7 }).success).toBe(false);
      expect(entry.payload.safeParse({ ...booking, channel: 3 }).success).toBe(false);
      expect(moneyMembersOf(entry.payload)).toStrictEqual([]);
      expect(openStringMembers(entry.payload)).toStrictEqual([]);
    }
  });
});

// add-booking-noshow task 1.5 (tests first) — "The alarm and the snooze reach the recipients only" (D-BKG-17 ·
// P3-RULE-08 · API-RT-02 / 03 · RT-11 = B · design D4 / D6): the payloads of the alarm handler (4.3) and the snooze (5.4)
// pass; the alarm declares no `customer_name`; neither entry has a money member or a free text.
describe('realtime catalogue — no-show entries', () => {
  const alarm = {
    booking_id: ID,
    branch_id: B3,
    starts_at: '2026-10-05T14:00:00+06:30',
    auto_cancel_at: '2026-10-05T14:40:00+06:30',
    snoozes_left: 4,
    actor_user_id: null,
  };
  const snoozed = {
    booking_id: ID,
    branch_id: B3,
    snoozes_left: 3,
    next_alarm_at: '2026-10-05T14:10:00+06:30',
    by_user_id: ID,
    actor_user_id: ID,
  };

  it('names the entity bookings / booking_id and is one entry each', () => {
    for (const entry of [bookingNoshowAlarm, bookingNoshowSnoozed]) {
      expect(entry.entity).toStrictEqual({ type: 'bookings', id_member: 'booking_id' });
      expect(REALTIME_EVENTS.filter((row) => row.name === entry.name)).toHaveLength(1);
    }
  });

  it('accepts the alarm of BK-SU at 2:00 PM (4 left) and the re-alarm at 2:10 PM (3 left)', () => {
    expect(bookingNoshowAlarm.payload.safeParse(alarm).success).toBe(true);
    expect(bookingNoshowAlarm.payload.safeParse({ ...alarm, snoozes_left: 3 }).success).toBe(true);
    expect(bookingNoshowAlarm.payload.safeParse({ ...alarm, snoozes_left: 5 }).success).toBe(false);
  });

  it('declares no customer_name on the alarm (RT-11 = B) — a payload with it is not sent', () => {
    expect(Object.keys(bookingNoshowAlarm.payload.shape)).not.toContain('customer_name');
    expect(bookingNoshowAlarm.payload.safeParse({ ...alarm, customer_name: 'Ma Su' }).success).toBe(
      false,
    );
  });

  it('accepts the snooze answer: 3 left with the next alarm, 0 left with none; refuses 4 left', () => {
    expect(bookingNoshowSnoozed.payload.safeParse(snoozed).success).toBe(true);
    expect(
      bookingNoshowSnoozed.payload.safeParse({ ...snoozed, snoozes_left: 0, next_alarm_at: null })
        .success,
    ).toBe(true);
    expect(bookingNoshowSnoozed.payload.safeParse({ ...snoozed, snoozes_left: 4 }).success).toBe(
      false,
    );
    expect(
      bookingNoshowSnoozed.payload.safeParse({ ...snoozed, by_user_id: undefined }).success,
    ).toBe(false);
  });

  it('has no money member and no open text on either entry', () => {
    for (const entry of [bookingNoshowAlarm, bookingNoshowSnoozed]) {
      expect(moneyMembersOf(entry.payload)).toStrictEqual([]);
      expect(openStringMembers(entry.payload)).toStrictEqual([]);
    }
    expect(bookingNoshowAlarm.payload.safeParse({ ...alarm, total_amount: 10_000 }).success).toBe(
      false,
    );
  });
});

// add-service-prices task 4.9 — the one shared `catalogue.changed` entry (Part 2 §13 · API-RT-03 · #41 design
// D3): `data` = `{ entity, id }` over the closed list, `branch_id` lifted by the envelope, no entity pair.
describe('add-service-prices · catalogue.changed (task 4.9)', () => {
  it('is one entry with no entity of its own', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'catalogue.changed')).toHaveLength(1);
    expect(catalogueChanged.entity).toBeNull();
    expect(CATALOGUE_ENTITIES).toStrictEqual(['category', 'service', 'options', 'prices']);
  });

  it('accepts every entity with or without a branch, and refuses a name, a note or another entity', () => {
    for (const entity of CATALOGUE_ENTITIES) {
      expect(catalogueChanged.payload.safeParse({ entity, id: ID }).success).toBe(true);
      expect(catalogueChanged.payload.safeParse({ entity, id: ID, branch_id: B3 }).success).toBe(
        true,
      );
    }
    const prices = { entity: 'prices', id: ID, branch_id: B3 };
    expect(catalogueChanged.payload.safeParse({ ...prices, name: 'Haircut' }).success).toBe(false);
    expect(catalogueChanged.payload.safeParse({ ...prices, entity: 'booking' }).success).toBe(
      false,
    );
    expect(catalogueChanged.payload.safeParse({ ...prices, id: 'Haircut' }).success).toBe(false);
  });
});

// add-schedule-patterns task 5.9 — spec "Pattern changes are announced to the branch and the employee" (Part 2 §13 ·
// API-RT-02 · API-RT-03 · design D3 step 10): one entry serves the branch copy and the employee copy of 5.3 / 5.4,
// the single-day copy of add-schedule-roster and the closure copy `{ branch_id, dates }` of Part 8.
describe('add-schedule-patterns · the schedule.changed catalogue row (task 5.9)', () => {
  const dates = ['2026-10-12', '2026-10-25'];

  it('is registered once and names the employee as its entity', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'schedule.changed')).toHaveLength(1);
    expect(scheduleChanged.entity).toStrictEqual({ type: 'employees', id_member: 'employee_id' });
  });

  it('accepts the branch copy, the one-branch and the several-branch employee copy', () => {
    for (const payload of [
      { branch_id: B3, employee_id: ID, dates },
      { employee_id: ID, dates },
    ])
      expect(scheduleChanged.payload.safeParse(payload).success).toBe(true);
  });

  it('accepts the single-day copy of the roster and the closure copy without an employee', () => {
    expect(
      scheduleChanged.payload.safeParse({
        branch_id: B3,
        employee_id: ID,
        dates: [dates[0], dates[0]],
      }).success,
    ).toBe(true);
    expect(scheduleChanged.payload.safeParse({ branch_id: B3, dates }).success).toBe(true);
  });

  it('refuses a missing range, a range that is not two dates and a member outside the list', () => {
    expect(scheduleChanged.payload.safeParse({ branch_id: B3, employee_id: ID }).success).toBe(
      false,
    );
    expect(
      scheduleChanged.payload.safeParse({ employee_id: ID, dates: ['2026-10-12'] }).success,
    ).toBe(false);
    expect(
      scheduleChanged.payload.safeParse({ employee_id: ID, dates: [...dates, '2026-10-26'] })
        .success,
    ).toBe(false);
    expect(
      scheduleChanged.payload.safeParse({ employee_id: ID, dates: ['12/10/2026', '25/10/2026'] })
        .success,
    ).toBe(false);
    expect(
      scheduleChanged.payload.safeParse({ employee_id: ID, dates, name: 'Ko Aung' }).success,
    ).toBe(false);
    expect(
      scheduleChanged.payload.safeParse({ employee_id: ID, dates, note: 'late' }).success,
    ).toBe(false);
  });

  it('has no money member and no free-text member', () => {
    expect(moneyMembersOf(scheduleChanged.payload)).toStrictEqual([]);
    expect(openStringMembers(scheduleChanged.payload)).toStrictEqual([]);
  });
});

// add-service-eligibility task 3.15 — spec "Eligibility changes are announced to the branch" (Part 2 §13 ·
// API-RT-02 / 03): one entry, ids only, the branch lifted by the envelope, no entity.
describe('add-service-eligibility · the eligibility.changed catalogue row (task 3.15)', () => {
  const BRANCH = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a10';
  const EMPLOYEE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a15';

  it('is registered once, with no entity and no family', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'eligibility.changed')).toHaveLength(1);
    expect(eligibilityChanged.entity).toBeNull();
    expect(eligibilityChanged.family).toBeUndefined();
  });

  it('carries the branch and a list of employee ids, strictly', () => {
    expect(
      eligibilityChanged.payload.safeParse({ branch_id: BRANCH, employee_ids: [EMPLOYEE] }).success,
    ).toBe(true);
    expect(Object.keys(eligibilityChanged.payload.shape)).toStrictEqual([
      'branch_id',
      'employee_ids',
    ]);
    for (const extra of [{ service_id: EMPLOYEE }, { name: 'Ma Thida' }]) {
      expect(
        eligibilityChanged.payload.safeParse({
          branch_id: BRANCH,
          employee_ids: [EMPLOYEE],
          ...extra,
        }).success,
      ).toBe(false);
    }
    expect(
      eligibilityChanged.payload.safeParse({ branch_id: BRANCH, employee_ids: ['x'] }).success,
    ).toBe(false);
  });
});

describe('add-leave-requests · the leave events (task 4.5 · design D9)', () => {
  const leave = {
    leave_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e90',
    employee_id: '0199a3f2-0000-7000-8000-000000000004',
    status: 1,
    start_date: '2026-10-08',
    end_date: '2026-10-08',
  };
  const entries = [leaveRequested, leaveDecided, leaveCancelled];

  it('are registered once each, for the leaves entity', () => {
    for (const entry of entries) {
      expect(REALTIME_EVENTS.filter((candidate) => candidate.name === entry.name)).toHaveLength(1);
      expect(entry.entity).toStrictEqual({ type: 'leaves', id_member: 'leave_id' });
    }
    expect(entries.map((entry) => entry.name)).toStrictEqual([
      'leave.requested',
      'leave.decided',
      'leave.cancelled',
    ]);
  });

  it('accept { leave_id, employee_id, status, start_date, end_date } for each leave status', () => {
    for (const entry of entries) {
      for (const status of [0, 1, 2, 3]) {
        expect(entry.payload.safeParse({ ...leave, status }).success).toBe(true);
      }
    }
  });

  it('refuse a status outside the leave codes, a decision note, a reason, a branch and an actor', () => {
    for (const entry of entries) {
      expect(entry.payload.safeParse({ ...leave, status: 4 }).success).toBe(false);
      for (const extra of ['decision_note', 'reason', 'branch_id', 'actor_user_id', 'amount']) {
        expect(entry.payload.safeParse({ ...leave, [extra]: 'x' }).success, extra).toBe(false);
      }
    }
  });
});

// add-purchases task 5.2 — spec "Post tells the drafter and the branches" (API-RT-02 · ADR-008 · RT-11 = B): the
// entry holds ids only, is strict and names its entity; no member is an amount or a text.
describe('add-purchases · the stock.purchase_posted event (task 5.2)', () => {
  const PURCHASE = '0199a3f2-0000-7000-9000-0000000000a1';
  const BRANCH_A = '0199a3f2-0000-7000-8002-000000000003';

  it('carries { purchase_id, branch_ids } and names its entity', () => {
    expect(Object.keys(stockPurchasePosted.payload.shape)).toStrictEqual([
      'purchase_id',
      'branch_ids',
    ]);
    expect(stockPurchasePosted.entity).toStrictEqual({
      type: 'purchases',
      id_member: 'purchase_id',
    });
    expect(
      stockPurchasePosted.payload.safeParse({ purchase_id: PURCHASE, branch_ids: [BRANCH_A] })
        .success,
    ).toBe(true);
  });

  it('is strict: no amount, no name, no line count, and ids must be uuids', () => {
    const payload = { purchase_id: PURCHASE, branch_ids: [BRANCH_A] };
    for (const extra of [{ total_amount: 85000 }, { supplier: 'Shwe Hla' }, { line_count: 2 }]) {
      expect(stockPurchasePosted.payload.safeParse({ ...payload, ...extra }).success).toBe(false);
    }
    expect(
      stockPurchasePosted.payload.safeParse({ purchase_id: 'x', branch_ids: [] }).success,
    ).toBe(false);
    expect(moneyMembersOf(stockPurchasePosted.payload)).toStrictEqual([]);
    expect(openStringMembers(stockPurchasePosted.payload)).toStrictEqual([]);
  });
});

// add-settings-store task 3.13 — spec "settings.changed reaches the company room" (Part 1 §11 · API-RT-02 / 03):
// one entry, the key of a setting and the branch only, no entity, no value.
describe('add-settings-store · the settings.changed catalogue row (task 3.13)', () => {
  const BRANCH = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a10';

  it('is registered once, with no entity and no family', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'settings.changed')).toHaveLength(1);
    expect(settingsChanged.entity).toBeNull();
    expect(settingsChanged.family).toBeUndefined();
  });

  it('takes a key of the catalogue and a branch or null, strictly', () => {
    const key = 'home_service.transport_fee_amount';
    expect(settingsChanged.payload.safeParse({ key, branch_id: BRANCH }).success).toBe(true);
    expect(settingsChanged.payload.safeParse({ key, branch_id: null }).success).toBe(true);
    expect(settingsChanged.payload.safeParse({ key: 'no.such_key', branch_id: null }).success).toBe(
      false,
    );
    expect(settingsChanged.payload.safeParse({ key, branch_id: null, value: 3000 }).success).toBe(
      false,
    );
    expect(Object.keys(settingsChanged.payload.shape)).toStrictEqual(['key', 'branch_id']);
  });
});

// add-stock-counts task 5.2 — spec "Phones counting together stay in step" (Part 6 §11 · API-RT-02 / 03 · RT-11 = B):
// one entry, ids, the status and the two progress numbers, strictly; the count is the entity; no amount, no name.
describe('add-stock-counts · the stock.count_updated catalogue row', () => {
  const COUNT = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1b01';

  it('is registered once, for the stock_counts entity, with no family', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'stock.count_updated')).toHaveLength(1);
    expect(stockCountUpdated.entity).toStrictEqual({ type: 'stock_counts', id_member: 'count_id' });
    expect(stockCountUpdated.family).toBeUndefined();
  });

  it('carries the count, its status and the progress, strictly', () => {
    expect(
      stockCountUpdated.payload.safeParse({ count_id: COUNT, status: 1, counted: 2, total: 3 })
        .success,
    ).toBe(true);
    expect(Object.keys(stockCountUpdated.payload.shape)).toStrictEqual([
      'count_id',
      'status',
      'counted',
      'total',
    ]);
    for (const bad of [
      { status: 3 },
      { counted: -1 },
      { total: 1.5 },
      { expected_quantity: 5 },
      { name: 'Pomade' },
      { note: 'x' },
    ]) {
      expect(
        stockCountUpdated.payload.safeParse({
          count_id: COUNT,
          status: 1,
          counted: 2,
          total: 3,
          ...bad,
        }).success,
      ).toBe(false);
    }
  });

  it('holds no money member and no open text member', () => {
    expect(moneyMembersOf(stockCountUpdated.payload)).toStrictEqual([]);
    expect(openStringMembers(stockCountUpdated.payload)).toStrictEqual([]);
  });
});

// add-stock-transfers task 5.2 — spec "Send announces the transfer to its receiver" and "Receive tells the creator and
// the sender" (Part 6 §11 · API-RT-02 / 03 · RT-11 = B): the two entries, strict, entity-named, ids and counts only.
describe('add-stock-transfers · the stock.transfer_sent and stock.transfer_received catalogue rows', () => {
  const TRANSFER = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1d01';
  const FROM = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1d02';
  const TO = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1d03';
  const EMPLOYEE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1d04';
  const sent = {
    transfer_id: TRANSFER,
    from_branch_id: FROM,
    to_branch_id: TO,
    receiver_type: 1,
    receiver_employee_id: EMPLOYEE,
    line_count: 1,
  };

  it('are registered once each, for the stock_transfers entity, with no family', () => {
    for (const entry of [stockTransferSent, stockTransferReceived]) {
      expect(REALTIME_EVENTS.filter((row) => row.name === entry.name)).toHaveLength(1);
      expect(entry.entity).toStrictEqual({ type: 'stock_transfers', id_member: 'transfer_id' });
      expect(entry.family).toBeUndefined();
    }
  });

  it('stock.transfer_sent carries exactly the six members of the spec, strictly', () => {
    expect(stockTransferSent.payload.safeParse(sent).success).toBe(true);
    expect(
      stockTransferSent.payload.safeParse({
        ...sent,
        receiver_type: 2,
        receiver_employee_id: null,
      }).success,
    ).toBe(true);
    expect(Object.keys(stockTransferSent.payload.shape)).toStrictEqual([
      'transfer_id',
      'from_branch_id',
      'to_branch_id',
      'receiver_type',
      'receiver_employee_id',
      'line_count',
    ]);
    for (const bad of [
      { receiver_type: 3 },
      { line_count: 0 },
      { notes: 'For the weekend' },
      { from_branch_name: 'Point 1.0' },
      { product: 'Pomade' },
    ]) {
      expect(stockTransferSent.payload.safeParse({ ...sent, ...bad }).success).toBe(false);
    }
    expect(moneyMembersOf(stockTransferSent.payload)).toStrictEqual([]);
    expect(openStringMembers(stockTransferSent.payload)).toStrictEqual([]);
  });

  it('stock.transfer_received carries the transfer and the two counts in pieces, strictly', () => {
    const ok = { transfer_id: TRANSFER, short: 1, over: 0 };
    expect(stockTransferReceived.payload.safeParse(ok).success).toBe(true);
    expect(Object.keys(stockTransferReceived.payload.shape)).toStrictEqual([
      'transfer_id',
      'short',
      'over',
    ]);
    for (const bad of [{ short: -1 }, { over: 1.5 }, { reason: 'One jar cracked' }]) {
      expect(stockTransferReceived.payload.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
    expect(moneyMembersOf(stockTransferReceived.payload)).toStrictEqual([]);
    expect(openStringMembers(stockTransferReceived.payload)).toStrictEqual([]);
  });
});

// add-stock-levels-usage task 5.6 — spec "Stock events carry ids, status and counts only" (Part 6 §11 · API-RT-02 /
// 03 · RT-11 = B · design D5 step 6 · D6): `stock.changed` and `stock.low`, strict, ids and counts, no name, note
// or amount.
describe('add-stock-levels-usage · the stock.changed and stock.low catalogue rows', () => {
  const BRANCH = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1c01';
  const PRODUCT = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1c02';

  it('are registered once each, with no family', () => {
    for (const entry of [stockChanged, stockLow]) {
      expect(REALTIME_EVENTS.filter((row) => row.name === entry.name)).toHaveLength(1);
      expect(entry.family).toBeUndefined();
    }
    expect(stockChanged.entity).toBeNull();
    expect(stockLow.entity).toStrictEqual({ type: 'products', id_member: 'product_id' });
  });

  it('stock.changed carries the branch, the products and one of seven sources, strictly', () => {
    const ok = { branch_id: BRANCH, product_ids: [PRODUCT], source: 'usage' };
    expect(stockChanged.payload.safeParse(ok).success).toBe(true);
    expect(Object.keys(stockChanged.payload.shape)).toStrictEqual([
      'branch_id',
      'product_ids',
      'source',
    ]);
    expect(STOCK_CHANGE_SOURCES).toHaveLength(7);
    for (const source of STOCK_CHANGE_SOURCES) {
      expect(stockChanged.payload.safeParse({ ...ok, source }).success).toBe(true);
    }
    for (const bad of [
      { source: 'threshold' },
      { product_ids: ['Pomade'] },
      { name: 'Pomade' },
      { note: 'x' },
      { quantity_delta: -1 },
    ]) {
      expect(stockChanged.payload.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
    expect(openStringMembers(stockChanged.payload)).toStrictEqual([]);
  });

  it('stock.low carries ids and the two counts, strictly', () => {
    const ok = { branch_id: BRANCH, product_id: PRODUCT, quantity_on_hand: -1, threshold: 2 };
    expect(stockLow.payload.safeParse(ok).success).toBe(true);
    expect(Object.keys(stockLow.payload.shape)).toStrictEqual([
      'branch_id',
      'product_id',
      'quantity_on_hand',
      'threshold',
    ]);
    for (const bad of [
      { threshold: 1.5 },
      { product_name: 'Shampoo' },
      { branch_name: 'Point 3.0' },
      { note: 'x' },
    ]) {
      expect(stockLow.payload.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
    expect(moneyMembersOf(stockLow.payload)).toStrictEqual([]);
    expect(openStringMembers(stockLow.payload)).toStrictEqual([]);
  });
});

// add-attendance-clock task 8.1 — "Clock events reach the employee and the attendance viewers only" (Part 5 §15 ·
// P5-RULE-19 · API-RT-02 · owner RT-11 = B): the catalogue entry `attendance.clocked` — strict, entity-named,
// and ids, the action and the time only.
describe('realtime catalogue — attendance.clocked', () => {
  const RECORD = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a21';
  const EMPLOYEE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a22';
  const BRANCH = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a23';
  const ACTOR = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a24';
  const payload = {
    record_id: RECORD,
    employee_id: EMPLOYEE,
    branch_id: BRANCH,
    action: 'in',
    at: '2026-10-05T10:12:00+06:30',
    actor_user_id: ACTOR,
  };

  it('is registered once, for the entity attendance_records', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'attendance.clocked')).toHaveLength(1);
    expect(attendanceClocked.entity).toStrictEqual({
      type: 'attendance_records',
      id_member: 'record_id',
    });
  });

  it('carries six members, strictly, and the six actions of Part 5 §15', () => {
    expect(Object.keys(attendanceClocked.payload.shape)).toStrictEqual([
      'record_id',
      'employee_id',
      'branch_id',
      'action',
      'at',
      'actor_user_id',
    ]);
    expect(ATTENDANCE_CLOCK_ACTIONS).toStrictEqual([
      'in',
      'out',
      'auto_out',
      'manual',
      'corrected',
      'voided',
    ]);
    for (const action of ATTENDANCE_CLOCK_ACTIONS) {
      expect(attendanceClocked.payload.safeParse({ ...payload, action }).success).toBe(true);
    }
    expect(attendanceClocked.payload.safeParse({ ...payload, actor_user_id: null }).success).toBe(
      true,
    );
    for (const bad of [
      { action: 'later' },
      { at: '2026-10-05' },
      { employee_name: 'Ko Min' },
      { note: 'late bus' },
      { latitude: 16.8 },
      { amount: 1 },
    ]) {
      expect(attendanceClocked.payload.safeParse({ ...payload, ...bad }).success).toBe(false);
    }
  });

  it('has no member that is a name, a note, an amount or a coordinate (RT-11 = B)', () => {
    const members = Object.keys(attendanceClocked.payload.shape);
    expect(
      members.filter((member) => /name|note|reason|amount|latitude|longitude/.test(member)),
    ).toStrictEqual([]);
  });

  it('the envelope lifts the branch and the actor; data is { record_id, employee_id, action, at }', () => {
    expect(buildEnvelope(attendanceClocked, payload, '2026-10-05T10:12:01+06:30')).toStrictEqual({
      event: 'attendance.clocked',
      at: '2026-10-05T10:12:01+06:30',
      branch_id: BRANCH,
      entity_type: 'attendance_records',
      entity_id: RECORD,
      actor_user_id: ACTOR,
      data: {
        record_id: RECORD,
        employee_id: EMPLOYEE,
        action: 'in',
        at: '2026-10-05T10:12:00+06:30',
      },
    });
  });
});

// add-payroll-runs task 2.3 — the `payroll.run_updated` row (API-RT-02 · P5-RULE-19): four members, no amount.
const RUN_ID = '6b2e1a40-7d3c-4f5a-9b8e-2c1d0e9f8a7b';

describe('add-payroll-runs · the payroll.run_updated catalogue row (task 2.3)', () => {
  it('is registered once, with the payroll_runs entity', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'payroll.run_updated')).toHaveLength(1);
    expect(payrollRunUpdated.entity).toStrictEqual({ type: 'payroll_runs', id_member: 'run_id' });
  });

  it('accepts { run_id, status, period_start, period_end } and nothing else', () => {
    const payload = {
      run_id: RUN_ID,
      status: 1,
      period_start: '2026-09-01',
      period_end: '2026-09-30',
    };
    expect(payrollRunUpdated.payload.safeParse(payload).success).toBe(true);
    expect(payrollRunUpdated.payload.safeParse({ ...payload, net_amount: 1 }).success).toBe(false);
    expect(payrollRunUpdated.payload.safeParse({ ...payload, status: 7 }).success).toBe(false);
    expect(Object.keys(payrollRunUpdated.payload.shape).some((name) => moneyMember(name, 1))).toBe(
      false,
    );
  });
});
