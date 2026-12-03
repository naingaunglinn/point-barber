import { PayrollWarningCode } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  type EntryWarningFacts,
  type WarningFacts,
  entryWarnings,
  runWarnings,
} from './warnings.js';

// add-payroll-runs task 1.10 — "The run lists its warnings by code".

const entry = (
  employee_id: string,
  members: Partial<EntryWarningFacts> = {},
): EntryWarningFacts => ({
  employee_id,
  open_exceptions: 0,
  no_salary: false,
  capped: false,
  override_stale: false,
  override_dropped: false,
  resigned: false,
  ...members,
});
const facts = (members: Partial<WarningFacts> = {}): WarningFacts => ({
  period_end: '2026-09-30',
  today: '2026-10-05',
  entries: [],
  pending_leaves: 0,
  leavers: [],
  closings_open: null,
  reopened_not_recalculated: false,
  ...members,
});
const codes = (list: { code: string }[]) => list.map((warning) => warning.code);

describe('runWarnings (task 1.10)', () => {
  it('a clean September run calculated on 05/Oct has none', () => {
    expect(runWarnings(facts({ entries: [entry('e1')] }))).toStrictEqual([]);
  });

  it('open exceptions: the count adds up over entries', () => {
    const list = runWarnings(
      facts({
        entries: [entry('e1', { open_exceptions: 2 }), entry('e2', { open_exceptions: 1 })],
      }),
    );
    expect(list).toStrictEqual([
      { code: PayrollWarningCode.OPEN_EXCEPTIONS, params: { count: 3 } },
    ]);
  });

  it('period_not_ended: the October run on 05/Oct has it, the September run does not', () => {
    expect(codes(runWarnings(facts({ period_end: '2026-10-31' })))).toStrictEqual([
      'period_not_ended',
    ]);
    expect(codes(runWarnings(facts({ period_end: '2026-10-05' })))).toStrictEqual([
      'period_not_ended',
    ]);
    expect(runWarnings(facts({ period_end: '2026-09-30' }))).toStrictEqual([]);
  });

  it('closings_open: an absent port or no open day omits it; present lists the items', () => {
    expect(runWarnings(facts({ closings_open: null }))).toStrictEqual([]);
    expect(runWarnings(facts({ closings_open: [] }))).toStrictEqual([]);
    const items = [{ branch_id: 'B1', dates: ['2026-09-05'] }];
    expect(runWarnings(facts({ closings_open: items }))).toStrictEqual([
      { code: PayrollWarningCode.CLOSINGS_OPEN, params: { items } },
    ]);
  });

  it('employee lists are sorted and name only the entries that carry the flag', () => {
    const list = runWarnings(
      facts({
        entries: [
          entry('e3', { no_salary: true, capped: true }),
          entry('e1', { no_salary: true, override_dropped: true }),
          entry('e2', { override_stale: true }),
        ],
      }),
    );
    expect(list).toStrictEqual([
      { code: 'no_salary', params: { employees: ['e1', 'e3'] } },
      { code: 'capped', params: { employees: ['e3'] } },
      { code: 'override_dropped', params: { employees: ['e1'] } },
      { code: 'override_stale', params: { employees: ['e2'] } },
    ]);
  });

  it('employees_left: a leaver with an outstanding balance, with or without an entry', () => {
    const list = runWarnings(
      facts({
        leavers: [
          { employee_id: 'naing', outstanding: 20_000n },
          { employee_id: 'paid-up', outstanding: 0n },
        ],
      }),
    );
    expect(list).toStrictEqual([{ code: 'employees_left', params: { employees: ['naing'] } }]);
  });

  it('pending leaves and the reopened run', () => {
    const list = runWarnings(facts({ pending_leaves: 2, reopened_not_recalculated: true }));
    expect(list).toStrictEqual([
      { code: 'pending_leaves', params: { count: 2 } },
      { code: 'reopened_not_recalculated', params: {} },
    ]);
  });

  it('never builds stale or period_gap (read live, or set at create)', () => {
    const all = runWarnings(
      facts({
        period_end: '2026-10-31',
        entries: [entry('e', { open_exceptions: 1, no_salary: true, capped: true })],
        pending_leaves: 1,
        reopened_not_recalculated: true,
        closings_open: [{ branch_id: 'B1', dates: ['2026-09-05'] }],
      }),
    );
    expect(codes(all)).not.toContain('stale');
    expect(codes(all)).not.toContain('period_gap');
  });
});

describe('entryWarnings (task 1.10)', () => {
  it('lists only the five entry codes, in the spec order', () => {
    const list = entryWarnings(
      entry('naing', {
        open_exceptions: 1,
        capped: true,
        no_salary: true,
        override_stale: true,
        resigned: true,
        override_dropped: true,
      }),
    );
    expect(codes(list)).toStrictEqual([
      'open_exceptions',
      'capped',
      'no_salary',
      'override_stale',
      'resigned',
    ]);
  });

  it('a plain entry has none', () => {
    expect(entryWarnings(entry('e1'))).toStrictEqual([]);
  });
});
