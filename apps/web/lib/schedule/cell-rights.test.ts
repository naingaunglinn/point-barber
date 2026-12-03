import { describe, expect, it } from 'vitest';

import { cellRights } from './cell-rights';

// add-schedule-roster task 5.4 — what a cell offers (owners RS1 · RS2 · C11 · AD-PERM-02): with the codes for
// the branch, inside the write window of 05/Oct/2026 (create 28/Sep … 26/Oct, edit and remove from 28/Sep,
// reset 05/Oct … 26/Oct), never on the caller's own row for today or earlier, never in a locked period.
const all = { createsAt: () => true, updatesAt: () => true, deletesAt: () => true };
const none = { createsAt: () => false, updatesAt: () => false, deletesAt: () => false };
const base = { today: '2026-10-05', advanceWindowDays: 14, own: false, locked: null };
const at = (date: string, extra: object = {}, access = all) =>
  cellRights(access, 'B3', { ...base, date, ...extra });

describe('add-schedule-roster · cellRights', () => {
  it('Scenario: windows — add 28/Sep ✔ 27/Sep ✖ 26/Oct ✔ 27/Oct ✖', () => {
    expect([
      at('2026-09-28').add,
      at('2026-09-27').add,
      at('2026-10-26').add,
      at('2026-10-27').add,
    ]).toStrictEqual([true, false, true, false]);
  });

  it('edit and remove only reach back to 28/Sep; reset starts today and stops at the horizon', () => {
    expect([at('2026-09-27').edit, at('2026-09-28').edit, at('2026-09-28').remove]).toStrictEqual([
      false,
      true,
      true,
    ]);
    expect([
      at('2026-10-04').reset,
      at('2026-10-05').reset,
      at('2026-10-26').reset,
      at('2026-10-27').reset,
    ]).toStrictEqual([false, true, true, false]);
  });

  it('Scenario: her own row — nothing for today or a past day, everything from tomorrow', () => {
    expect(at('2026-10-05', { own: true })).toStrictEqual({
      add: false,
      edit: false,
      remove: false,
      reset: false,
    });
    expect(at('2026-10-06', { own: true }).add).toBe(true);
  });

  it('a holder without the code for the branch gets nothing', () => {
    expect(at('2026-10-06', {}, none)).toStrictEqual({
      add: false,
      edit: false,
      remove: false,
      reset: false,
    });
  });

  it('a locked period is read-only, its neighbours are not', () => {
    const locked = { start: '2026-10-01', end: '2026-10-31' };
    expect(at('2026-10-10', { locked }).add).toBe(false);
    expect(at('2026-09-30', { locked }).add).toBe(true);
  });
});
