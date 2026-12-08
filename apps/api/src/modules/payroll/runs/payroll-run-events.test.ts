import { moneyMember, userRoom } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { payrollRunEvents } from './payroll-run-events.js';

// add-payroll-runs task 2.3 — the pure builder of `payroll.run_updated` (design D8 · API-RT-02): four members,
// no money member, `user:` rooms each once.
const RUN = {
  id: '0199a3f2-0000-7000-8000-0000000000aa',
  status: 1,
  period_start: '2026-09-01',
  period_end: '2026-09-30',
};
const ADMIN = '0199a3f2-0000-7000-8002-00000000e001';
const OTHER = '0199a3f2-0000-7000-8002-00000000e002';

describe('payrollRunEvents.updated', () => {
  it('carries { run_id, status, period_start, period_end } and no money member', () => {
    const event = payrollRunEvents.updated(RUN, [ADMIN]);
    expect([event.name, event.payload]).toStrictEqual([
      'payroll.run_updated',
      { run_id: RUN.id, status: 1, period_start: '2026-09-01', period_end: '2026-09-30' },
    ]);
    expect(Object.keys(event.payload).some((name) => moneyMember(name, 1))).toBe(false);
  });

  it('goes to the user rooms given, each once and in order', () => {
    expect(payrollRunEvents.updated(RUN, [ADMIN, OTHER, ADMIN]).rooms).toStrictEqual([
      userRoom(ADMIN),
      userRoom(OTHER),
    ]);
  });

  it('refuses a status that is no run status', () => {
    expect(() => payrollRunEvents.updated({ ...RUN, status: 9 }, [])).toThrow();
  });
});
