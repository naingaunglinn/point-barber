import { type Mmk, PnlNoteCode, moneyFromWire } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { RevenueFigures } from '../ports/pnl-ports.js';
import {
  composeNotes,
  composeRevenue,
  completenessMember,
  isFutureMonth,
  monthRange,
  monthsBetween,
  netOf,
} from './pnl-rules.js';
import type { IncomeGroup, PnlCompleteness } from './pnl-types.js';

// add-pnl task 1.5 — the pure rules with the September and October figures of the spec Purpose (CG-TEST-02 ·
// CG-TIME-05): "The month is a Myanmar calendar month…", "Revenue, expenses and net…", "Notes appear exactly when…".
const mmk = (n: number): Mmk => moneyFromWire(n);

describe('monthRange', () => {
  it.each([
    ['2026-10', '2026-10-01', '2026-10-31'],
    ['2026-09', '2026-09-01', '2026-09-30'],
    ['2024-02', '2024-02-01', '2024-02-29'],
    ['2026-02', '2026-02-01', '2026-02-28'],
    ['2026-12', '2026-12-01', '2026-12-31'],
    ['2026-01', '2026-01-01', '2026-01-31'],
  ])('%s runs from %s to %s', (month, from, to) => {
    expect(monthRange(month)).toStrictEqual({ from, to });
  });

  it('refuses a text that is not a month', () => {
    expect(() => monthRange('2026-13')).toThrow(RangeError);
    expect(() => monthRange('2026-1')).toThrow(RangeError);
  });
});

describe('isFutureMonth', () => {
  it('today 05/Oct: October is not a future month, November is', () => {
    expect(isFutureMonth('2026-10', '2026-10-05')).toBe(false);
    expect(isFutureMonth('2026-11', '2026-10-05')).toBe(true);
    expect(isFutureMonth('2026-09', '2026-10-05')).toBe(false);
  });

  it('31/Oct 23:59 → today 2026-10-31: November is future; 01/Nov 00:00 → today 2026-11-01: it is not', () => {
    expect(isFutureMonth('2026-11', '2026-10-31')).toBe(true);
    expect(isFutureMonth('2026-11', '2026-11-01')).toBe(false);
  });

  it('a far-past month has no lower bound', () => {
    expect(isFutureMonth('2025-01', '2026-10-05')).toBe(false);
  });
});

describe('monthsBetween', () => {
  it('one month', () => {
    expect(monthsBetween('2026-10', '2026-10')).toStrictEqual(['2026-10']);
  });

  it('twelve months across a year end, ascending', () => {
    const months = monthsBetween('2025-11', '2026-10');
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2025-11');
    expect(months[1]).toBe('2025-12');
    expect(months[2]).toBe('2026-01');
    expect(months[11]).toBe('2026-10');
  });

  it('thirteen months is a RangeError', () => {
    expect(() => monthsBetween('2025-10', '2026-10')).toThrow(RangeError);
  });

  it('an inverted range is empty (proposal reading 7)', () => {
    expect(monthsBetween('2026-10', '2026-09')).toStrictEqual([]);
  });
});

const september: RevenueFigures = {
  services_amount: mmk(88_000),
  products_amount: mmk(12_000),
  transport_amount: mmk(6_000),
  service_charge_amount: mmk(400),
  tax_amount: mmk(420),
  refunds_amount: mmk(-3_000),
  sales_net_amount: mmk(103_400),
  finished_sales_count: 10,
};
const october: RevenueFigures = {
  services_amount: mmk(44_000),
  products_amount: mmk(0),
  transport_amount: mmk(0),
  service_charge_amount: mmk(0),
  tax_amount: mmk(0),
  refunds_amount: mmk(-8_000),
  sales_net_amount: mmk(36_000),
  finished_sales_count: 4,
};
const category = {
  id: 'c1',
  name_mm: 'Other income',
  name_en: null,
  sort_order: 2,
  system_code: null,
};

describe('composeRevenue', () => {
  it('September at B3: total 113,400 = 103,400 + 10,000, tax in no member', () => {
    const revenue = composeRevenue(september, [{ category, amount: mmk(10_000) }]);
    expect(revenue.sales_net_amount).toBe(103_400n);
    expect(revenue.manual_incomes_amount).toBe(10_000n);
    expect(revenue.total_amount).toBe(113_400n);
    expect(Object.keys(revenue)).not.toContain('tax_amount');
  });

  it('October at B3: no income, total 36,000', () => {
    const revenue = composeRevenue(october, []);
    expect(revenue.manual_incomes_amount).toBe(0n);
    expect(revenue.total_amount).toBe(36_000n);
  });

  it('the company in October: 166,000 + 50,000 = 216,000', () => {
    const company: RevenueFigures = { ...october, sales_net_amount: mmk(166_000) };
    const incomes: IncomeGroup[] = [{ category, amount: mmk(50_000) }];
    expect(composeRevenue(company, incomes).total_amount).toBe(216_000n);
  });

  it('a month with refunds above its sales is negative', () => {
    const lossy: RevenueFigures = { ...october, sales_net_amount: mmk(-2_000) };
    expect(composeRevenue(lossy, []).total_amount).toBe(-2_000n);
  });
});

describe('netOf', () => {
  it('September: 113,400 − 697,000 = −583,600', () => {
    expect(netOf(mmk(113_400), mmk(697_000))).toBe(-583_600n);
  });

  it('October: 36,000 − (−44,000) = 80,000', () => {
    expect(netOf(mmk(36_000), mmk(-44_000))).toBe(80_000n);
  });

  it('the company in October: 216,000 − 196,000 = 20,000', () => {
    expect(netOf(mmk(216_000), mmk(196_000))).toBe(20_000n);
  });
});

const none = { count: 0, amount: mmk(0) };
const quiet: PnlCompleteness = {
  days_not_closed: 0,
  payroll_finalized: true,
  pending_expenses: none,
  pending_incomes: none,
  outstanding_must_return_amount: mmk(0),
};

describe('composeNotes', () => {
  it('the company in October: all six notes in the one order', () => {
    const notes = composeNotes(
      {
        days_not_closed: 11,
        payroll_finalized: false,
        pending_expenses: { count: 1, amount: mmk(12_000) },
        pending_incomes: { count: 1, amount: mmk(20_000) },
        outstanding_must_return_amount: mmk(42_000),
      },
      mmk(50_000),
    );
    expect(notes.map((note) => note.code)).toStrictEqual([
      PnlNoteCode.REVERSALS_INCLUDED,
      PnlNoteCode.DAYS_NOT_CLOSED,
      PnlNoteCode.PAYROLL_NOT_FINALIZED,
      PnlNoteCode.PENDING_EXPENSES,
      PnlNoteCode.PENDING_INCOMES,
      PnlNoteCode.OUTSTANDING_MUST_RETURN,
    ]);
    expect(notes[0]?.params).toStrictEqual({ amount: 50_000 });
    expect(notes[1]?.params).toStrictEqual({ count: 11 });
    expect(notes[2]?.params).toBeUndefined();
    expect(notes[3]?.params).toStrictEqual({ count: 1, amount: 12_000 });
    expect(notes[5]?.params).toStrictEqual({ amount: 42_000 });
  });

  it('the quiet month with no payroll: only payroll_not_finalized', () => {
    const notes = composeNotes({ ...quiet, payroll_finalized: false }, mmk(0));
    expect(notes).toStrictEqual([{ code: PnlNoteCode.PAYROLL_NOT_FINALIZED }]);
  });

  it('a covered, quiet month has no note at all', () => {
    expect(composeNotes(quiet, mmk(0))).toStrictEqual([]);
  });

  it('each note is present only when its value is above 0', () => {
    expect(
      composeNotes({ ...quiet, pending_incomes: { count: 0, amount: mmk(0) } }, mmk(0)),
    ).toStrictEqual([]);
    expect(
      composeNotes({ ...quiet, outstanding_must_return_amount: mmk(30_000) }, mmk(0)),
    ).toStrictEqual([{ code: PnlNoteCode.OUTSTANDING_MUST_RETURN, params: { amount: 30_000 } }]);
  });
});

describe('completenessMember', () => {
  it('keeps the five members and drops the amounts of the notes', () => {
    expect(
      completenessMember({
        days_not_closed: 1,
        payroll_finalized: false,
        pending_expenses: { count: 1, amount: mmk(12_000) },
        pending_incomes: { count: 1, amount: mmk(20_000) },
        outstanding_must_return_amount: mmk(30_000),
      }),
    ).toStrictEqual({
      days_not_closed: 1,
      payroll_finalized: false,
      pending_expenses: 1,
      pending_incomes: 1,
      outstanding_must_return_amount: 30_000,
    });
  });
});
