// The receivable schemas of add-receivables as OpenAPI Part 5 writes them — copied on 26/Nov/2026 from
// point-sdd docs/api/openapi/part5-commission-payroll-attendance.yaml (components.schemas `Receivable`,
// `ReceivableCreate`, `ReceivableUpdate`, `RepaymentCreate`, `OutstandingItem`). CI does not check out
// point-sdd, so the copy lives here, as for Part 2 – 4 (part2-4-contract.ts). Only the members, types,
// formats, enums and required lists are kept.

const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };
const dateTime = { type: 'string', format: 'date-time' };
const nullable = (schema: Record<string, unknown>) => ({
  ...schema,
  type: [schema.type, 'null'],
});
const kind = { type: 'integer', enum: [1, 2] };
const employee = {
  type: 'object',
  required: ['id', 'display_name'],
  properties: {
    id: uuid,
    display_name: { type: 'string' },
    employee_code: nullable({ type: 'string' }),
  },
};
const userRef = {
  type: 'object',
  required: ['user_id', 'display_name'],
  properties: { user_id: uuid, display_name: { type: 'string' } },
};

export const RECEIVABLE_SCHEMAS: Record<string, Record<string, unknown>> = {
  Receivable: {
    type: 'object',
    required: [
      'id',
      'employee',
      'kind',
      'principal_amount',
      'installment_amount',
      'issued_at',
      'issued_by',
      'status',
      'repaid_amount',
      'pending_deduction_amount',
      'balance_amount',
      'repayments',
      'updated_at',
    ],
    properties: {
      id: uuid,
      employee,
      kind,
      principal_amount: { type: 'integer' },
      installment_amount: nullable({ type: 'integer' }),
      repayment_start_date: nullable(date),
      issued_at: dateTime,
      issued_by: userRef,
      cash_out_id: nullable(uuid),
      reason: nullable({ type: 'string' }),
      status: { type: 'integer', enum: [0, 1, 2] },
      settled_at: nullable(dateTime),
      repaid_amount: { type: 'integer' },
      pending_deduction_amount: { type: 'integer' },
      balance_amount: { type: 'integer' },
      repayments: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'amount', 'source', 'created_at'],
          properties: {
            id: uuid,
            amount: { type: 'integer' },
            source: { type: 'string', enum: ['payroll', 'cash'] },
            run_id: nullable(uuid),
            period_start: nullable(date),
            received_at: nullable(dateTime),
            received_by: { oneOf: [userRef, { type: 'null' }] },
            note: nullable({ type: 'string' }),
            created_at: dateTime,
          },
        },
      },
      updated_at: dateTime,
    },
  },
  ReceivableCreate: {
    type: 'object',
    required: ['employee_id', 'kind', 'principal_amount', 'reason'],
    properties: {
      employee_id: uuid,
      kind,
      principal_amount: { type: 'integer' },
      installment_amount: nullable({ type: 'integer' }),
      repayment_start_date: nullable(date),
      reason: { type: 'string' },
      issued_at: nullable(dateTime),
    },
  },
  ReceivableUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      installment_amount: nullable({ type: 'integer' }),
      repayment_start_date: nullable(date),
      reason: { type: 'string' },
      expected_updated_at: dateTime,
    },
  },
  RepaymentCreate: {
    type: 'object',
    required: ['amount'],
    properties: {
      amount: { type: 'integer' },
      received_at: nullable(dateTime),
      note: nullable({ type: 'string' }),
    },
  },
  OutstandingItem: {
    type: 'object',
    required: [
      'employee',
      'employee_status',
      'advance_balance_amount',
      'loan_balance_amount',
      'pending_deduction_amount',
      'commission_reversal_outstanding_amount',
    ],
    properties: {
      employee,
      employee_status: { type: 'integer' },
      advance_balance_amount: { type: 'integer' },
      loan_balance_amount: { type: 'integer' },
      pending_deduction_amount: { type: 'integer' },
      commission_reversal_outstanding_amount: { type: 'integer' },
      last_run_period_end: nullable(date),
    },
  },
};

/**
 * The eight operations of P5.RCV.01 – 08 (OpenAPI Part 5): `<method> <path>` → operationId. Their paths
 * are added with the controllers (A2: the three reads; A3 – A5: the writes; A7: outstanding).
 */
export const RECEIVABLE_OPERATIONS: Record<string, string> = {
  'get /receivables': 'receivableList',
  'post /receivables': 'receivableIssue',
  'get /receivables/{id}': 'receivableGet',
  'patch /receivables/{id}': 'receivableUpdate',
  'post /receivables/{id}/repayments': 'receivableCashRepayment',
  'post /receivables/{id}/cancel': 'receivableCancel',
  'get /payroll/outstanding': 'payrollOutstanding',
  'get /me/receivables': 'myReceivables',
};
