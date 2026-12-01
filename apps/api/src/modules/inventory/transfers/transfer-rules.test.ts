import { describe, expect, it } from 'vitest';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { lineDifference, lineFlag, mergedReceiver, totalsOf } from './transfer-rules.js';

// add-stock-transfers tasks 1.4 / 4.1 / 4.3 — the pure rules of design D4 · D7 · D8: the line flag and totals, the
// flags of a list row, the receiver of the merged row and the receive body against the lines.

const line = (quantity_sent: number, quantity_received: number | null) => ({
  quantity_sent,
  quantity_received,
});
const A = '01939f5e-0000-7000-8000-00000000000a';
const B = '01939f5e-0000-7000-8000-00000000000b';

describe('line flag, difference and totals', () => {
  it('short when less arrived, over when more, none when equal or not received', () => {
    expect([line(5, 4), line(2, 3), line(5, 5), line(5, null)].map(lineFlag)).toStrictEqual([
      'short',
      'over',
      null,
      null,
    ]);
    expect([line(5, 4), line(2, 3), line(5, null)].map(lineDifference)).toStrictEqual([
      -1,
      1,
      null,
    ]);
  });

  it('totals: received is null until every line has one; short and over are in pieces', () => {
    expect(totalsOf([line(5, null)])).toStrictEqual({ sent: 5, received: null, short: 0, over: 0 });
    expect(totalsOf([line(5, 4), line(2, 3), line(1, 1)])).toStrictEqual({
      sent: 8,
      received: 8,
      short: 1,
      over: 1,
    });
    expect(totalsOf([line(5, 0)])).toStrictEqual({ sent: 5, received: 0, short: 5, over: 0 });
  });
});

describe('the receiver of the merged row (D4)', () => {
  const employee = { receiver_type: 1, receiver_employee_id: A };
  it('keeps the stored receiver, clears it for all staff, and needs a name when switching back', () => {
    expect(mergedReceiver(employee, {})).toStrictEqual(employee);
    expect(mergedReceiver(employee, { receiver_type: 2 })).toStrictEqual({
      receiver_type: 2,
      receiver_employee_id: null,
    });
    expect(
      mergedReceiver(
        { receiver_type: 2, receiver_employee_id: null },
        { receiver_type: 1, receiver_employee_id: B },
      ),
    ).toStrictEqual({ receiver_type: 1, receiver_employee_id: B });
    expect(() =>
      mergedReceiver({ receiver_type: 2, receiver_employee_id: null }, { receiver_type: 1 }),
    ).toThrow(ProblemException);
  });
});
