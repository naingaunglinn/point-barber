// The payroll run schemas of add-payroll-runs as OpenAPI Part 5 writes them — copied on 02/Dec/2026 from
// point-sdd docs/api/openapi/part5-commission-payroll-attendance.yaml (components.schemas `PayrollRunCreate`,
// `ReasonBody`, `PayrollLineCreate`, `PayrollLineUpdate`, `AttendanceItemOverride`, `PayrollRun`,
// `PayrollRunListItem`, `PayrollEntryListItem`, `PayrollEntry`, `PayrollLine`, `PayrollAttendanceItem`,
// `CommissionResult`, `CommissionLine`, `RunTotals`). CI does not check out point-sdd, so the copy lives
// here, as for receivables. Only the members, types, formats, enums and required lists are kept.

type Schema = Record<string, unknown>;

const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };
const dateTime = { type: 'string', format: 'date-time' };
const integer = { type: 'integer' };
const nullable = (schema: Schema): Schema => ({ ...schema, type: [schema.type, 'null'] });
const codes = (values: number[]): Schema => ({ type: 'integer', enum: values });
const object = (properties: Record<string, Schema>, required: string[]): Schema => ({
  type: 'object',
  required,
  properties,
});
const userRef = object({ user_id: uuid, display_name: { type: 'string' } }, [
  'user_id',
  'display_name',
]);
const employee = object(
  { id: uuid, display_name: { type: 'string' }, employee_code: nullable({ type: 'string' }) },
  ['id', 'display_name'],
);
const warning = object({ code: { type: 'string' }, params: { type: 'object' } }, ['code']);
const warnings = { type: 'array', items: warning };
const periodType = codes([1, 2, 3, 4]);
const runStatus = codes([0, 1, 2, 3, 4, 5]);
const totals = object(
  {
    employees: integer,
    basic_amount: integer,
    commission_amount: integer,
    gross_amount: integer,
    deduction_amount: integer,
    net_amount: integer,
  },
  ['employees', 'gross_amount', 'deduction_amount', 'net_amount'],
);
const optionalUser = nullable({ ...userRef, type: 'object' });
const reasonText = nullable({ type: 'string' });

const lineSchema = object(
  {
    id: uuid,
    category: object(
      {
        id: uuid,
        name_mm: { type: 'string' },
        name_en: nullable({ type: 'string' }),
        system_code: nullable({ type: 'integer', enum: [1, 2, 3, 4, 5, 6, 7, 8] }),
      },
      ['id', 'name_mm', 'system_code'],
    ),
    kind: codes([1, 2]),
    source: codes([1, 2]),
    description_mm: { type: 'string' },
    description_en: nullable({ type: 'string' }),
    amount: integer,
    auto_amount: nullable(integer),
    override_reason: reasonText,
    override_by: optionalUser,
    commission_result_id: nullable(uuid),
    employee_receivable_id: nullable(uuid),
    sort_order: integer,
    updated_at: dateTime,
  },
  ['id', 'category', 'kind', 'source', 'description_mm', 'amount', 'sort_order', 'updated_at'],
);

const itemSchema = object(
  {
    id: uuid,
    item_date: date,
    item_type: codes([1, 2, 3, 4, 5]),
    attendance_exception_id: nullable(uuid),
    leave_id: nullable(uuid),
    minutes: nullable(integer),
    day_portion: nullable({ type: 'number', enum: [0.5, 1] }),
    auto_deduction_amount: integer,
    deduction_amount: integer,
    override_reason: reasonText,
    override_by: optionalUser,
    updated_at: dateTime,
  },
  ['id', 'item_date', 'item_type', 'auto_deduction_amount', 'deduction_amount', 'updated_at'],
);

const commissionLine = object(
  {
    id: uuid,
    kind: codes([1, 2]),
    sale_item_id: nullable(uuid),
    refund_item_id: nullable(uuid),
    original_line_id: nullable(uuid),
    branch_id: uuid,
    base_amount: integer,
    rate_percent: { type: 'number' },
    commission_amount: integer,
    label: { type: 'string' },
  },
  ['id', 'kind', 'branch_id', 'base_amount', 'rate_percent', 'commission_amount', 'label'],
);

const commissionResult = object(
  {
    id: uuid,
    assignment_id: uuid,
    branch_id: nullable(uuid),
    commissionable_amount: integer,
    commission_amount: integer,
    effective_rate_percent: { type: 'number' },
    tier_breakdown: {
      type: 'array',
      items: object(
        {
          tier_order: integer,
          from_amount: integer,
          to_amount: nullable(integer),
          rate_percent: { type: 'number' },
          base_amount: integer,
          commission_amount: integer,
        },
        ['tier_order', 'from_amount', 'rate_percent', 'base_amount', 'commission_amount'],
      ),
    },
    lines: { type: 'array', items: commissionLine },
  },
  [
    'id',
    'assignment_id',
    'commissionable_amount',
    'commission_amount',
    'effective_rate_percent',
    'tier_breakdown',
    'lines',
  ],
);

export const PAYROLL_RUN_SCHEMAS: Record<string, Schema> = {
  PayrollRunCreate: object({ period_type: periodType, period_start: date, period_end: date }, [
    'period_start',
    'period_end',
  ]),
  PayrollLineCreate: object(
    {
      category_id: uuid,
      description_mm: { type: 'string' },
      description_en: nullable({ type: 'string' }),
      amount: integer,
      expected_updated_at: dateTime,
    },
    ['category_id', 'description_mm', 'amount', 'expected_updated_at'],
  ),
  PayrollLineUpdate: object(
    {
      amount: integer,
      override_reason: reasonText,
      description_mm: { type: 'string' },
      description_en: nullable({ type: 'string' }),
      expected_updated_at: dateTime,
    },
    ['expected_updated_at'],
  ),
  AttendanceItemOverride: object(
    { deduction_amount: integer, override_reason: reasonText, expected_updated_at: dateTime },
    ['deduction_amount', 'expected_updated_at'],
  ),
  RunTotals: totals,
  PayrollRunListItem: object(
    {
      id: uuid,
      period_type: periodType,
      period_start: date,
      period_end: date,
      status: runStatus,
      totals,
      paid_at: nullable(dateTime),
      reopen_count: integer,
      updated_at: dateTime,
    },
    [
      'id',
      'period_type',
      'period_start',
      'period_end',
      'status',
      'totals',
      'reopen_count',
      'updated_at',
    ],
  ),
  PayrollRun: object(
    {
      id: uuid,
      period_type: periodType,
      period_start: date,
      period_end: date,
      status: runStatus,
      rules_snapshot: nullable({ type: 'object' }),
      totals,
      calculated_at: nullable(dateTime),
      calculated_by: optionalUser,
      finalized_at: nullable(dateTime),
      finalized_by: optionalUser,
      published_at: nullable(dateTime),
      published_by: optionalUser,
      paid_at: nullable(dateTime),
      paid_by: optionalUser,
      paid_note: nullable({ type: 'string' }),
      reopen_count: integer,
      last_reopened_at: nullable(dateTime),
      last_reopened_by: optionalUser,
      last_reopen_reason: nullable({ type: 'string' }),
      cancelled_at: nullable(dateTime),
      created_by: userRef,
      warnings,
      actions: object(
        {
          calculate: { type: 'boolean' },
          finalize: { type: 'boolean' },
          publish: { type: 'boolean' },
          mark_paid: { type: 'boolean' },
          reopen: { type: 'boolean' },
          cancel: { type: 'boolean' },
        },
        ['calculate', 'finalize', 'publish', 'mark_paid', 'reopen', 'cancel'],
      ),
      created_at: dateTime,
      updated_at: dateTime,
    },
    [
      'id',
      'period_type',
      'period_start',
      'period_end',
      'status',
      'totals',
      'reopen_count',
      'created_by',
      'warnings',
      'actions',
      'created_at',
      'updated_at',
    ],
  ),
  PayrollEntryListItem: object(
    {
      id: uuid,
      employee,
      basic_salary_amount: integer,
      commission_amount: integer,
      other_earnings_amount: integer,
      gross_amount: integer,
      deduction_amount: integer,
      net_amount: integer,
      warnings,
    },
    [
      'id',
      'employee',
      'basic_salary_amount',
      'commission_amount',
      'other_earnings_amount',
      'gross_amount',
      'deduction_amount',
      'net_amount',
      'warnings',
    ],
  ),
  PayrollLine: lineSchema,
  PayrollAttendanceItem: itemSchema,
  CommissionLine: commissionLine,
  CommissionResult: commissionResult,
  PayrollEntry: object(
    {
      id: uuid,
      run_id: uuid,
      run_status: runStatus,
      employee,
      basic_salary_amount: integer,
      gross_amount: integer,
      deduction_amount: integer,
      net_amount: integer,
      late_count: integer,
      late_minutes: integer,
      absent_days: { type: 'number' },
      unpaid_leave_days: { type: 'number' },
      scheduled_days: { type: 'number' },
      lines: { type: 'array', items: lineSchema },
      attendance_items: { type: 'array', items: itemSchema },
      commission: { type: 'array', items: commissionResult },
      receivables: {
        type: 'array',
        items: object(
          {
            receivable_id: uuid,
            kind: codes([1, 2]),
            line_id: nullable(uuid),
            balance_before_amount: integer,
            deducted_amount: integer,
            balance_after_amount: integer,
          },
          [
            'receivable_id',
            'kind',
            'balance_before_amount',
            'deducted_amount',
            'balance_after_amount',
          ],
        ),
      },
      allocation: object(
        {
          snapshot: { type: 'boolean' },
          basis: codes([1, 2, 3, 4]),
          rows: {
            type: 'array',
            items: object(
              { branch_id: uuid, ratio: { type: 'number' }, allocated_gross_amount: integer },
              ['branch_id', 'ratio', 'allocated_gross_amount'],
            ),
          },
        },
        ['snapshot', 'rows'],
      ),
      warnings,
      explanations: { type: 'array', items: { type: 'string' } },
      note: nullable({ type: 'string' }),
      updated_at: dateTime,
    },
    [
      'id',
      'run_id',
      'run_status',
      'employee',
      'basic_salary_amount',
      'gross_amount',
      'deduction_amount',
      'net_amount',
      'lines',
      'attendance_items',
      'commission',
      'receivables',
      'allocation',
      'warnings',
      'updated_at',
    ],
  ),
};

/**
 * The eleven operations of P5.RUN.01 – 10 and 15 (OpenAPI Part 5): `<method> <path>` → operationId. Their
 * paths are added with the controllers (A2 – A6); finalize, publish, mark-paid, reopen and the payslip file
 * are row 54's.
 */
export const PAYROLL_RUN_OPERATIONS: Record<string, string> = {
  'get /payroll-runs': 'payrollRunList',
  'post /payroll-runs': 'payrollRunCreate',
  'get /payroll-runs/{id}': 'payrollRunGet',
  'post /payroll-runs/{id}/calculate': 'payrollRunCalculate',
  'get /payroll-runs/{id}/entries': 'payrollEntryList',
  'get /payroll-runs/{id}/entries/{entry_id}': 'payrollEntryGet',
  'post /payroll-runs/{id}/entries/{entry_id}/lines': 'payrollLineAdd',
  'patch /payroll-runs/{id}/entries/{entry_id}/lines/{line_id}': 'payrollLineUpdate',
  'post /payroll-runs/{id}/entries/{entry_id}/lines/{line_id}/remove': 'payrollLineRemove',
  'patch /payroll-runs/{id}/entries/{entry_id}/attendance-items/{item_id}': 'payrollItemOverride',
  'post /payroll-runs/{id}/cancel': 'payrollRunCancel',
};
