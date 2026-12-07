import { describe, expect, it } from 'vitest';

import { type ClockedRecord, clockedEvent } from './attendance-events.js';

// add-attendance-clock task 8.1 — the pure builder of `attendance.clocked` (design D7a · P5-RULE-19 · API-RT-01 /
// 02 · owner RT-11 = B): rooms are `user:` rooms only, the employee first and no room twice; the payload holds
// ids, the action and the time.
const MIN = '0199a3f2-0000-7000-8002-00000000e005';
const HNIN = '0199a3f2-0000-7000-8002-00000000e002';
const ZIN = '0199a3f2-0000-7000-8002-00000000e001';
const RECORD: ClockedRecord = {
  record_id: '0199a3f2-0000-7000-800b-000000000001',
  employee_id: '0199a3f2-0000-7000-8003-00000000e005',
  employee_user_id: MIN,
  branch_id: '0199a3f2-0000-7000-8001-0000000000b3',
  action: 'in',
  at: new Date('2026-10-05T10:12:00+06:30'),
  actor_user_id: MIN,
};

describe('add-attendance-clock · attendance.clocked builder', () => {
  it('Scenario: Ko Min clocks in — his room, then the viewers, no branch or company room', () => {
    const event = clockedEvent(RECORD, [HNIN, ZIN]);
    expect(event.name).toBe('attendance.clocked');
    expect(event.rooms).toStrictEqual([`user:${MIN}`, `user:${HNIN}`, `user:${ZIN}`]);
    expect(event.payload).toStrictEqual({
      record_id: RECORD.record_id,
      employee_id: RECORD.employee_id,
      branch_id: RECORD.branch_id,
      action: 'in',
      at: '2026-10-05T10:12:00+06:30',
      actor_user_id: MIN,
    });
    expect(Object.keys(event.payload)).not.toContain('rooms');
  });

  it('Scenario: an employee who also holds the code, or a holder of two grants, is one room', () => {
    const event = clockedEvent(RECORD, [MIN, HNIN, HNIN, ZIN, ZIN]);
    expect(event.rooms).toStrictEqual([`user:${MIN}`, `user:${HNIN}`, `user:${ZIN}`]);
  });

  it('Scenario: no viewer — only the employee', () => {
    expect(clockedEvent(RECORD, []).rooms).toStrictEqual([`user:${MIN}`]);
  });

  it('Scenario: out and auto_out carry the instant of the close', () => {
    const closed = new Date('2026-10-05T13:00:00+06:30');
    for (const action of ['out', 'auto_out'] as const) {
      expect(clockedEvent({ ...RECORD, action, at: closed }, []).payload).toMatchObject({
        action,
        at: '2026-10-05T13:00:00+06:30',
      });
    }
  });
});
