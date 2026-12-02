import {
  payrollAttendanceItemSchema,
  payrollEntryListItemSchema,
  payrollLineSchema,
  payrollRunListItemSchema,
  payrollRunSchema,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  EMPTY_TOTALS,
  type NameLookup,
  type PayrollAttendanceItemRow,
  type PayrollEntryRow,
  type PayrollLineRow,
  type PayrollRunRow,
  attendanceItemDto,
  entryListItemDto,
  lineDto,
  runDto,
  runListItemDto,
  totalsDto,
} from './payroll-run.mappers.js';

// add-payroll-runs task 1.11 — the DTO mappers: money as JSON integers, instants with milliseconds and the
// +06:30 offset, names through the lookup, and every DTO valid against its response schema.

const ID = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';
const OTHER = '6b2e3a1f-7d1c-4c9f-8e68-1d2a3b4c5d6e';
const names: NameLookup = { user: (userId) => (userId === ID ? 'U Kyaw Zin' : '') };
const at = new Date('2026-10-05T03:30:00.123Z'); // 10:00:00.123 in Myanmar

const run = (members: Partial<PayrollRunRow> = {}): PayrollRunRow => ({
  id: OTHER,
  period_type: 1,
  period_start: '2026-09-01',
  period_end: '2026-09-30',
  status: 2,
  rules_snapshot: { grace: 10 },
  calculated_at: at,
  calculated_by_user_id: ID,
  finalized_at: null,
  finalized_by_user_id: null,
  published_at: null,
  published_by_user_id: null,
  paid_at: null,
  paid_by_user_id: null,
  paid_note: null,
  reopen_count: 0,
  last_reopened_at: null,
  last_reopened_by_user_id: null,
  last_reopen_reason: null,
  cancelled_at: null,
  created_by_user_id: ID,
  created_at: at,
  updated_at: at,
  ...members,
});
const totals = {
  employees: 3,
  basic_amount: 900_000n,
  commission_amount: 8_850n,
  gross_amount: 958_850n,
  deduction_amount: 0n,
  net_amount: 958_850n,
};
const actions = {
  calculate: true,
  finalize: false,
  publish: false,
  mark_paid: false,
  reopen: false,
  cancel: true,
};

describe('totalsDto', () => {
  it('turns bigint sums into JSON integers', () => {
    expect(totalsDto(totals)).toStrictEqual({
      employees: 3,
      basic_amount: 900_000,
      commission_amount: 8_850,
      gross_amount: 958_850,
      deduction_amount: 0,
      net_amount: 958_850,
    });
  });

  it('a never-calculated run has all zeros', () => {
    expect(totalsDto(EMPTY_TOTALS).employees).toBe(0);
    expect(totalsDto(EMPTY_TOTALS).net_amount).toBe(0);
  });
});

describe('runListItemDto / runDto', () => {
  it('the list item is valid, with millisecond instants', () => {
    const dto = runListItemDto(run(), totals);
    expect(payrollRunListItemSchema.safeParse(dto).success).toBe(true);
    expect(dto.updated_at).toBe('2026-10-05T10:00:00.123+06:30');
    expect(dto.paid_at).toBeNull();
  });

  it('the run carries names, warnings and actions', () => {
    const warning = { code: 'period_not_ended', params: {} };
    const dto = runDto(run(), totals, names, [warning], actions);
    expect(payrollRunSchema.safeParse(dto).success).toBe(true);
    expect(dto.calculated_by).toStrictEqual({ user_id: ID, display_name: 'U Kyaw Zin' });
    expect(dto.created_by.display_name).toBe('U Kyaw Zin');
    expect(dto.finalized_by).toBeNull();
    expect(dto.calculated_at).toBe('2026-10-05T10:00:00.123+06:30');
    expect(dto.warnings).toStrictEqual([warning]);
    expect(dto.actions).toStrictEqual(actions);
  });

  it('a DRAFT run has no snapshot and no calculation', () => {
    const dto = runDto(
      run({ status: 1, rules_snapshot: null, calculated_at: null, calculated_by_user_id: null }),
      EMPTY_TOTALS,
      names,
      [],
      actions,
    );
    expect(payrollRunSchema.safeParse(dto).success).toBe(true);
    expect([dto.rules_snapshot, dto.calculated_at, dto.calculated_by]).toStrictEqual([
      null,
      null,
      null,
    ]);
  });
});

describe('entryListItemDto', () => {
  const entry: PayrollEntryRow = {
    id: ID,
    employee_id: OTHER,
    employee_code: 'E007',
    display_name: 'Ko Min',
    basic_salary_amount: 300_000n,
    commission_amount: 4_050n,
    gross_amount: 305_050n,
    deduction_amount: 1_000n,
    net_amount: 304_050n,
  };

  it('splits the gross into basic, commission and the other earnings', () => {
    const dto = entryListItemDto(entry, []);
    expect(payrollEntryListItemSchema.safeParse(dto).success).toBe(true);
    expect(dto.other_earnings_amount).toBe(1_000);
    expect(dto.gross_amount - dto.deduction_amount).toBe(dto.net_amount);
    expect(dto.employee).toStrictEqual({
      id: OTHER,
      display_name: 'Ko Min',
      employee_code: 'E007',
    });
  });

  it('an employee without a code has a null code', () => {
    expect(
      entryListItemDto({ ...entry, employee_code: null }, []).employee.employee_code,
    ).toBeNull();
  });
});

describe('lineDto', () => {
  const line: PayrollLineRow = {
    id: ID,
    category_id: OTHER,
    category_name_mm: 'Basic',
    category_name_en: null,
    category_system_code: 1,
    kind: 1,
    source: 1,
    description_mm: 'Basic salary',
    description_en: null,
    amount: 300_000n,
    auto_amount: 300_000n,
    override_reason: null,
    override_by_user_id: null,
    commission_result_id: null,
    employee_receivable_id: null,
    sort_order: 10,
    updated_at: at,
  };

  it('an AUTO line is valid and money is an integer', () => {
    const dto = lineDto(line, names);
    expect(payrollLineSchema.safeParse(dto).success).toBe(true);
    expect(dto.amount).toBe(300_000);
    expect(dto.override_by).toBeNull();
  });

  it('an overridden line names who did it; an admin-made category has no system code', () => {
    const dto = lineDto(
      {
        ...line,
        category_system_code: null,
        amount: 4_167n,
        auto_amount: 8_333n,
        override_reason: 'Half day',
        override_by_user_id: ID,
      },
      names,
    );
    expect(payrollLineSchema.safeParse(dto).success).toBe(true);
    expect(dto.category.system_code).toBeNull();
    expect(dto.override_by).toStrictEqual({ user_id: ID, display_name: 'U Kyaw Zin' });
  });
});

describe('attendanceItemDto', () => {
  const item: PayrollAttendanceItemRow = {
    id: ID,
    item_date: '2026-09-21',
    item_type: 3,
    attendance_exception_id: OTHER,
    leave_id: null,
    minutes: null,
    day_portion: '0.5',
    auto_deduction_amount: 4_167n,
    deduction_amount: 4_167n,
    override_reason: null,
    override_by_user_id: null,
    updated_at: at,
  };

  it('reads numeric(3,1) as a number and stays valid', () => {
    const dto = attendanceItemDto(item, names);
    expect(payrollAttendanceItemSchema.safeParse(dto).success).toBe(true);
    expect(dto.day_portion).toBe(0.5);
    expect(attendanceItemDto({ ...item, day_portion: '1.0' }, names).day_portion).toBe(1);
    expect(attendanceItemDto({ ...item, day_portion: null }, names).day_portion).toBeNull();
  });
});
