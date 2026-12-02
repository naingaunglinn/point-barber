import { moneyMember, receivableCreateSchema, userRoom } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { receivableEvents } from './events/receivable-events.js';

// add-receivables task 3.6 — the pure builder of `receivable.changed` (design D9 · API-RT-02): ids and
// status only, rooms de-duplicated and all `user:` rooms.
const RECEIVABLE = {
  id: '0199a3f2-0000-7000-8000-0000000000aa',
  employee_id: '0199a3f2-0000-7000-8003-00000000e004',
  status: 1,
};
const KO_AUNG = '0199a3f2-0000-7000-8002-00000000e004';
const ADMIN = '0199a3f2-0000-7000-8002-00000000e001';

describe('receivableEvents.changed', () => {
  it('carries the receivable id, the employee id and the status, and no money member', () => {
    const event = receivableEvents.changed(RECEIVABLE, [KO_AUNG, ADMIN]);
    expect([event.name, event.payload]).toStrictEqual([
      'receivable.changed',
      { receivable_id: RECEIVABLE.id, employee_id: RECEIVABLE.employee_id, status: 1 },
    ]);
    expect(Object.keys(event.payload).some((name) => moneyMember(name, 1))).toBe(false);
  });

  it('goes to the user rooms given, each once and in order', () => {
    const event = receivableEvents.changed(RECEIVABLE, [KO_AUNG, ADMIN, KO_AUNG]);
    expect(event.rooms).toStrictEqual([userRoom(KO_AUNG), userRoom(ADMIN)]);
  });

  it('refuses a status that is no receivable status', () => {
    expect(() => receivableEvents.changed({ ...RECEIVABLE, status: 7 }, [])).toThrow();
  });
});

describe('the issue body of the reason rule', () => {
  it('a blank reason fails on the reason member (the controller answers reason_required)', () => {
    const result = receivableCreateSchema.safeParse({
      employee_id: RECEIVABLE.employee_id,
      kind: 1,
      principal_amount: 1,
      reason: '  ',
    });
    expect(result.error?.issues.map((issue) => [issue.path, issue.code])).toStrictEqual([
      [['reason'], 'too_small'],
    ]);
  });
});
