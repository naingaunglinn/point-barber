import { describe, expect, it } from 'vitest';

import {
  attendanceLeaveQuerySchema,
  bookingsCustomersQuerySchema,
  closingCashQuerySchema,
  commissionPayrollQuerySchema,
  expensesPnlQuerySchema,
  reportCommonQuerySchema,
  salesReportQuerySchema,
  stockReportQuerySchema,
} from './queries.js';
import { reportCatalogItemSchema, reportResultSchema } from './schemas.js';

// add-reports-sales task 1.3 — spec "Every report answers one ReportResult" (P8-RULE-14 · API-DATA-08 ·
// P8.RPT.01 – .07): the bounds of the common query, one test at each edge.
const BRANCH = '0198a000-0000-7000-8000-0000000000b3';
const issues = (result: { success: boolean; error?: { issues: { code: string }[] } }) =>
  result.error?.issues.map((issue) => issue.code) ?? [];

describe('the common report query', () => {
  it('limit: 0 and 101 fail, 1 and 100 pass, none is 25', () => {
    expect(reportCommonQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(reportCommonQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(reportCommonQuerySchema.parse({ limit: '1' }).limit).toBe(1);
    expect(reportCommonQuerySchema.parse({ limit: '100' }).limit).toBe(100);
    expect(reportCommonQuerySchema.parse({}).limit).toBe(25);
  });

  it('a bad date fails', () => {
    expect(reportCommonQuerySchema.safeParse({ from: '2026-13-01' }).success).toBe(false);
    expect(reportCommonQuerySchema.safeParse({ to: '05/Oct/2026' }).success).toBe(false);
    expect(reportCommonQuerySchema.parse({ from: '2026-10-01', to: '2026-10-05' })).toMatchObject({
      from: '2026-10-01',
      to: '2026-10-05',
    });
  });

  it('branch_id: one value and a repeated one both become a list; a non-uuid fails', () => {
    expect(reportCommonQuerySchema.parse({ branch_id: BRANCH }).branch_id).toStrictEqual([BRANCH]);
    expect(reportCommonQuerySchema.parse({ branch_id: [BRANCH, BRANCH] }).branch_id).toHaveLength(
      2,
    );
    expect(reportCommonQuerySchema.safeParse({ branch_id: 'B3' }).success).toBe(false);
  });

  it('compare is the word true or false', () => {
    expect(reportCommonQuerySchema.parse({ compare: 'true' }).compare).toBe(true);
    expect(reportCommonQuerySchema.parse({ compare: 'false' }).compare).toBe(false);
    expect(reportCommonQuerySchema.safeParse({ compare: 'yes' }).success).toBe(false);
  });
});

describe('the report queries', () => {
  it('① line_type takes 1, 2 and 3 and refuses 4', () => {
    expect(salesReportQuerySchema.parse({ line_type: ['1', '3'] }).line_type).toStrictEqual([1, 3]);
    expect(salesReportQuerySchema.safeParse({ line_type: '4' }).success).toBe(false);
  });

  it('① group_by and detail take only their listed values', () => {
    expect(salesReportQuerySchema.parse({ group_by: 'week', detail: 'sales' })).toMatchObject({
      group_by: 'week',
    });
    expect(salesReportQuerySchema.safeParse({ group_by: 'year' }).success).toBe(false);
    expect(salesReportQuerySchema.safeParse({ detail: 'visits' }).success).toBe(false);
  });

  it('⑤ has no compare and takes status 1 or 2; ⑥ has no sort', () => {
    expect(closingCashQuerySchema.parse({ compare: 'true' })).not.toHaveProperty('compare');
    expect(closingCashQuerySchema.parse({ status: ['1', '2'] }).status).toStrictEqual([1, 2]);
    expect(closingCashQuerySchema.safeParse({ status: '3' }).success).toBe(false);
    expect(expensesPnlQuerySchema.parse({ sort: '-amount' })).not.toHaveProperty('sort');
    expect(expensesPnlQuerySchema.safeParse({ paid_via: '4' }).success).toBe(false);
  });

  it('names the failed bound as the Zod issue', () => {
    expect(issues(reportCommonQuerySchema.safeParse({ limit: '101' }))).toStrictEqual(['too_big']);
  });
});

describe('the result shapes', () => {
  it('a catalogue item and a result carry the members of the OpenAPI', () => {
    expect(
      reportCatalogItemSchema.safeParse({
        key: 'sales',
        number: 1,
        path: '/reports/sales',
        code: 'report_sales.view',
        level: 'branch',
        default_preset: 'this_month',
        filters: [],
        details: ['sales'],
        export_allowed: false,
      }).success,
    ).toBe(true);
    expect(
      reportResultSchema.safeParse({
        report_key: 'sales',
        period: { from: '2026-10-01', to: '2026-10-05' },
        scope: { level: 'branches', branch_ids: [BRANCH] },
        filters: {},
        summary: [{ key: 'net_sales_amount', value: 39000, unit: 'money', comparison: null }],
        breakdowns: [],
        detail: null,
        flags: [],
        notes: [],
        generated_at: '2026-10-05T18:00:00+06:30',
      }).success,
    ).toBe(true);
  });
});

// add-reports-operations task 1.3 — P8.RPT.08 – .11 (§12 parameters only): one test at each bound, and the
// parameters a report does not take are REFUSED (400), not stripped as ⑤ and ⑥ do.
describe('the report queries of ⑦ – ⑩', () => {
  const failed = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
    result.success ? [] : (result.error?.issues.map((issue) => String(issue.path[0])) ?? []);

  it('⑨ channel takes 1 and 2 and refuses 0 and 3; location_type likewise', () => {
    expect(bookingsCustomersQuerySchema.parse({ channel: '1' }).channel).toBe(1);
    expect(bookingsCustomersQuerySchema.parse({ channel: '2' }).channel).toBe(2);
    expect(bookingsCustomersQuerySchema.safeParse({ channel: '3' }).success).toBe(false);
    expect(bookingsCustomersQuerySchema.safeParse({ channel: '0' }).success).toBe(false);
    expect(bookingsCustomersQuerySchema.parse({ location_type: '2' }).location_type).toBe(2);
    expect(bookingsCustomersQuerySchema.safeParse({ location_type: '3' }).success).toBe(false);
  });

  it('⑨ takes compare, sort, a barber list and the one detail `bookings`', () => {
    expect(
      bookingsCustomersQuerySchema.parse({
        compare: 'true',
        sort: '-starts_at',
        booked_employee_id: BRANCH,
        detail: 'bookings',
      }),
    ).toMatchObject({ compare: true, sort: '-starts_at', booked_employee_id: [BRANCH] });
    expect(bookingsCustomersQuerySchema.safeParse({ detail: 'sales' }).success).toBe(false);
  });

  it('⑩ movement_type takes 1 – 8 and refuses 0 and 9; one value and a repeated one are lists', () => {
    expect(stockReportQuerySchema.parse({ movement_type: '1' }).movement_type).toStrictEqual([1]);
    expect(stockReportQuerySchema.parse({ movement_type: ['6', '8'] }).movement_type).toStrictEqual(
      [6, 8],
    );
    expect(stockReportQuerySchema.safeParse({ movement_type: '9' }).success).toBe(false);
    expect(stockReportQuerySchema.safeParse({ movement_type: '0' }).success).toBe(false);
  });

  it('⑩ takes product_id and category_id lists and sort; compare answers a refusal', () => {
    expect(
      stockReportQuerySchema.parse({
        product_id: BRANCH,
        category_id: [BRANCH],
        sort: 'occurred_at',
      }),
    ).toMatchObject({ product_id: [BRANCH], category_id: [BRANCH], sort: 'occurred_at' });
    expect(stockReportQuerySchema.safeParse({ product_id: 'Pomade' }).success).toBe(false);
    expect(failed(stockReportQuerySchema.safeParse({ compare: 'true' }))).toStrictEqual([
      'compare',
    ]);
    expect(failed(stockReportQuerySchema.safeParse({ compare: 'false' }))).toStrictEqual([
      'compare',
    ]);
  });

  it('⑦ and ⑧ refuse compare and sort; ⑧ names the sort it was given (`-minutes`)', () => {
    for (const schema of [commissionPayrollQuerySchema, attendanceLeaveQuerySchema]) {
      expect(failed(schema.safeParse({ compare: 'true' }))).toStrictEqual(['compare']);
      expect(failed(schema.safeParse({ sort: '-minutes' }))).toStrictEqual(['sort']);
      expect(schema.safeParse({ employee_id: BRANCH }).success).toBe(true);
    }
  });

  it('⑦ takes the details by_employee_month and receivables; ⑧ takes exceptions only', () => {
    expect(commissionPayrollQuerySchema.parse({ detail: 'receivables' }).detail).toBe(
      'receivables',
    );
    expect(commissionPayrollQuerySchema.safeParse({ detail: 'exceptions' }).success).toBe(false);
    expect(attendanceLeaveQuerySchema.parse({ detail: 'exceptions' }).detail).toBe('exceptions');
    expect(attendanceLeaveQuerySchema.safeParse({ detail: 'by_employee_month' }).success).toBe(
      false,
    );
  });

  it('the common bounds hold on all four', () => {
    for (const schema of [
      commissionPayrollQuerySchema,
      attendanceLeaveQuerySchema,
      bookingsCustomersQuerySchema,
      stockReportQuerySchema,
    ]) {
      expect(schema.parse({}).limit).toBe(25);
      expect(schema.safeParse({ limit: '101' }).success).toBe(false);
      expect(schema.safeParse({ from: '2026-13-01' }).success).toBe(false);
    }
  });

  it('a catalogue item may be private, number 10, and open on today', () => {
    expect(
      reportCatalogItemSchema.safeParse({
        key: 'commission_payroll',
        number: 7,
        path: '/reports/commission-payroll',
        code: 'report_commission_payroll.view',
        level: 'private',
        default_preset: 'this_month',
        filters: ['employee_id'],
        details: ['by_employee_month', 'receivables'],
        export_allowed: false,
      }).success,
    ).toBe(true);
    expect(
      reportCatalogItemSchema.safeParse({
        key: 'stock',
        number: 10,
        path: '/reports/stock',
        code: 'report_stock.view',
        level: 'branch',
        default_preset: 'today',
        filters: [],
        details: ['movements'],
        export_allowed: true,
      }).success,
    ).toBe(true);
  });
});
