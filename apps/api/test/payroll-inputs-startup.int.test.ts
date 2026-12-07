import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PayrollInputRegistry } from '../src/modules/payroll/index.js';
import { PeopleDirectory } from '../src/modules/people/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-payroll-runs task 3.1 — the start-up test of each port (design D1 · spec "The inputs of other modules come
// through registered ports"): with the whole application started, `sales` and `scheduling` have registered
// their four ports and `ClosingGate` is still optional (row 44); and `PeopleDirectory.employeeStates`.
let s: SeededApp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
});
afterAll(() => s.close());

describe('add-payroll-runs · the ports are registered at start-up', () => {
  it('SalesInputs, AttendanceInputs, ScheduleInputs and LeaveInputs resolve; ClosingGate is absent, not an error', () => {
    const registry = s.app.get(PayrollInputRegistry);
    expect(typeof registry.sales.serviceLines).toBe('function');
    expect(typeof registry.sales.refundItems).toBe('function');
    expect(typeof registry.attendance.exceptions).toBe('function');
    expect(typeof registry.attendance.records).toBe('function');
    expect(typeof registry.schedule.shifts).toBe('function');
    expect(typeof registry.leave.leaves).toBe('function');
    expect(registry.closings).toBeUndefined();
  });
});

describe('add-payroll-runs · PeopleDirectory.employeeStates', () => {
  it('answers id, employee_code and status of the employees that exist, in one list ordered by id', async () => {
    const { E004, E005 } = FIXTURE_IDS.employees;
    const missing = '00000000-0000-4000-8000-000000000999';
    const rows = await s.app
      .get(TransactionRunner)
      .run((tx) => s.app.get(PeopleDirectory).employeeStates(tx, [E005, missing, E004]));
    expect(rows.map((r) => r.id)).toStrictEqual([E004, E005].sort());
    for (const row of rows) {
      expect(row.employee_code).not.toBe('');
      expect(Number.isInteger(row.status)).toBe(true);
    }
    expect(
      await s.app
        .get(TransactionRunner)
        .run((tx) => s.app.get(PeopleDirectory).employeeStates(tx, [])),
    ).toStrictEqual([]);
  });
});
