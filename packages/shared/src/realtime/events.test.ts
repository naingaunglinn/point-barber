import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { EmployeeReceivableStatus } from '../constants/status.js';

import {
  notificationCreated,
  notificationReadAll,
  notificationUpdated,
  REALTIME_EVENTS,
  receivableChanged,
} from './events.js';
import { moneyMember } from './guards.js';

// add-receivables task 1.5 — spec "`receivable.changed` goes to the employee and the payroll holders"
// (API-RT-02 · ADR-008): the row of the catalogue and its payload without an amount.

const ID = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';

describe('add-receivables · the receivable.changed catalogue row (task 1.5)', () => {
  it('is registered once, with the employee_receivables entity', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'receivable.changed')).toHaveLength(1);
    expect(receivableChanged.entity).toStrictEqual({
      type: 'employee_receivables',
      id_member: 'receivable_id',
    });
  });

  it('accepts { receivable_id, employee_id, status } and nothing else', () => {
    const payload = { receivable_id: ID, employee_id: ID, status: EmployeeReceivableStatus.ACTIVE };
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
    const updated = { notification_id: ID, change: 'read', unread_count: 2 };
    expect(notificationUpdated.payload.safeParse(updated).success).toBe(true);
    expect(notificationUpdated.payload.safeParse({ ...updated, change: 'moved' }).success).toBe(
      false,
    );
    expect(notificationReadAll.payload.safeParse({ unread_count: 0 }).success).toBe(true);
    expect(notificationReadAll.payload.safeParse({ unread_count: 0, rooms: [] }).success).toBe(
      false,
    );
  });

  it('name no member like an amount and carry no text', () => {
    for (const entry of entries) {
      for (const [name, member] of Object.entries(entry.payload.shape)) {
        // A string member (an enum such as `change: 'read'`) is not money; only a number can be.
        const sample = member instanceof z.ZodNumber ? 1 : 'x';
        expect(moneyMember(name, sample)).toBe(false);
        expect(['text', 'title', 'body', 'message']).not.toContain(name);
      }
    }
  });
});
