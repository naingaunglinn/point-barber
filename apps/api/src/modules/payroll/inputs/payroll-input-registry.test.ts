import { describe, expect, it } from 'vitest';

import type {
  AttendanceInputs,
  ClosingGate,
  LeaveInputs,
  SalesInputs,
  ScheduleInputs,
} from './payroll-input-ports.js';
import { PayrollInputRegistry } from './payroll-input-registry.js';

// add-payroll-runs task 1.12 (design D1) — a missing port is a wiring error naming the port; ClosingGate is
// optional until row 44.

const sales: SalesInputs = {
  serviceLines: () => Promise.resolve({ rows: [], next: null }),
  refundItems: () => Promise.resolve({ rows: [], next: null }),
};
const attendance: AttendanceInputs = {
  exceptions: () => Promise.resolve([]),
  records: () => Promise.resolve([]),
};
const schedule: ScheduleInputs = { shifts: () => Promise.resolve([]) };
const leave: LeaveInputs = { leaves: () => Promise.resolve([]) };
const closings: ClosingGate = { openDays: () => Promise.resolve([]) };

describe('PayrollInputRegistry', () => {
  it('names the port and the module that has not registered it', () => {
    const registry = new PayrollInputRegistry();
    expect(() => registry.sales).toThrow('No SalesInputs registered (SalesModule not loaded)');
    expect(() => registry.attendance).toThrow(
      'No AttendanceInputs registered (SchedulingModule not loaded)',
    );
    expect(() => registry.schedule).toThrow(
      'No ScheduleInputs registered (SchedulingModule not loaded)',
    );
    expect(() => registry.leave).toThrow('No LeaveInputs registered (SchedulingModule not loaded)');
  });

  it('ClosingGate is optional: absent gives undefined, not an error', () => {
    expect(new PayrollInputRegistry().closings).toBeUndefined();
  });

  it('returns each port once registered, each independent of the others', () => {
    const registry = new PayrollInputRegistry();
    registry.useSales(sales);
    expect(registry.sales).toBe(sales);
    expect(() => registry.attendance).toThrow();
    registry.useAttendance(attendance);
    registry.useSchedule(schedule);
    registry.useLeave(leave);
    registry.useClosings(closings);
    expect([
      registry.attendance,
      registry.schedule,
      registry.leave,
      registry.closings,
    ]).toStrictEqual([attendance, schedule, leave, closings]);
  });
});
