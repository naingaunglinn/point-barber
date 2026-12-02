// The cash-out schemas of add-cash-outs-returns as OpenAPI Part 7 writes them — copied on 01/Dec/2026 from
// point-sdd docs/api/openapi/part7-finance-closing.yaml (components.schemas `CashOutCreate`, `CashOutUpdate`,
// `CashReturn`, `CashReturnCreate`, `CashOutListItem`, `CashOut`, `CashOutReduced`). CI does not check out
// point-sdd, so the copy lives here, as for Part 2 – 5 (part5-receivables-contract.ts). Only the members,
// types, formats, enums and required lists are kept.

const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };
const dateTime = { type: 'string', format: 'date-time' };
const nullable = (schema: Record<string, unknown>) => ({
  ...schema,
  type: [schema.type, 'null'],
});
const orNull = (schema: Record<string, unknown>) => ({ oneOf: [schema, { type: 'null' }] });
const userRef = {
  type: 'object',
  required: ['user_id', 'display_name'],
  properties: { user_id: uuid, display_name: { type: 'string' } },
};
const accountingType = { type: 'integer', enum: [1, 2, 3, 4] };
const state = {
  type: 'string',
  enum: ['done', 'outstanding', 'charged_to_expense', 'returned', 'cancelled'],
};
const reason = {
  type: 'object',
  required: ['id', 'name_mm'],
  properties: { id: uuid, name_mm: { type: 'string' }, name_en: nullable({ type: 'string' }) },
};
const takenBy = {
  type: 'object',
  required: ['display_name'],
  properties: { user_id: nullable(uuid), display_name: { type: 'string' } },
};
const employee = {
  type: 'object',
  required: ['id', 'display_name'],
  properties: { id: uuid, display_name: { type: 'string' } },
};
const amount = { type: 'integer' };

const listProperties = {
  id: uuid,
  branch_id: uuid,
  reason,
  accounting_type: accountingType,
  amount,
  note: nullable({ type: 'string' }),
  occurred_at: dateTime,
  business_date: date,
  recorded_by: userRef,
  taken_by: orNull(takenBy),
  employee: orNull(employee),
  employee_hidden: { type: 'boolean' },
  returned_amount: amount,
  outstanding_amount: amount,
  state,
};
const listRequired = [
  'id',
  'branch_id',
  'reason',
  'accounting_type',
  'amount',
  'occurred_at',
  'business_date',
  'recorded_by',
  'employee_hidden',
  'returned_amount',
  'outstanding_amount',
  'state',
];

const cashReturn = {
  type: 'object',
  required: [
    'id',
    'cash_out_id',
    'branch_id',
    'amount',
    'returned_at',
    'business_date',
    'received_by',
    'created_at',
  ],
  properties: {
    id: uuid,
    cash_out_id: uuid,
    branch_id: uuid,
    amount,
    returned_at: dateTime,
    business_date: date,
    received_by: userRef,
    note: nullable({ type: 'string' }),
    reversal_expense_id: nullable(uuid),
    cancelled_at: nullable(dateTime),
    cancelled_by: orNull(userRef),
    cancel_reason: nullable({ type: 'string' }),
    created_at: dateTime,
  },
};

export const CASH_OUT_SCHEMAS: Record<string, Record<string, unknown>> = {
  CashOutCreate: {
    type: 'object',
    required: ['branch_id', 'reason_id', 'amount'],
    properties: {
      branch_id: uuid,
      reason_id: uuid,
      amount,
      note: nullable({ type: 'string' }),
      occurred_at: dateTime,
      taken_by_user_id: nullable(uuid),
      taken_by_name: nullable({ type: 'string' }),
      expected_return_date: nullable(date),
      employee_id: nullable(uuid),
      receivable: orNull({
        type: 'object',
        properties: {
          installment_amount: nullable({ type: 'integer' }),
          repayment_start_date: nullable(date),
        },
      }),
    },
  },
  CashOutUpdate: {
    type: 'object',
    required: ['edit_reason'],
    properties: {
      amount,
      note: nullable({ type: 'string' }),
      occurred_at: dateTime,
      reason_id: uuid,
      taken_by_user_id: nullable(uuid),
      taken_by_name: nullable({ type: 'string' }),
      expected_return_date: nullable(date),
      edit_reason: { type: 'string' },
    },
  },
  CashReturn: cashReturn,
  CashReturnCreate: {
    type: 'object',
    required: ['amount'],
    properties: {
      branch_id: nullable(uuid),
      amount,
      returned_at: dateTime,
      note: nullable({ type: 'string' }),
    },
  },
  CashOutListItem: { type: 'object', required: listRequired, properties: listProperties },
  CashOut: {
    type: 'object',
    required: [...listRequired, 'returns', 'day_status', 'actions', 'created_at'],
    properties: {
      ...listProperties,
      expected_return_date: nullable(date),
      receivable_id: nullable(uuid),
      expense_id: nullable(uuid),
      conversion_expense_id: nullable(uuid),
      age_days: nullable({ type: 'integer' }),
      converted_expense_at: nullable(dateTime),
      settled_at: nullable(dateTime),
      cancelled_at: nullable(dateTime),
      cancelled_by: orNull(userRef),
      cancel_reason: nullable({ type: 'string' }),
      returns: { type: 'array', items: cashReturn },
      day_status: { type: 'integer', enum: [1, 2] },
      actions: {
        type: 'object',
        required: ['can_edit', 'can_cancel', 'can_return'],
        properties: {
          can_edit: { type: 'boolean' },
          can_cancel: { type: 'boolean' },
          can_return: { type: 'boolean' },
        },
      },
      created_at: dateTime,
    },
  },
  CashOutReduced: {
    type: 'object',
    required: [
      'id',
      'branch_id',
      'accounting_type',
      'state',
      'outstanding_amount',
      'reduced',
      'returns',
    ],
    properties: {
      id: uuid,
      branch_id: uuid,
      accounting_type: accountingType,
      state,
      outstanding_amount: amount,
      reduced: { type: 'boolean', enum: [true] },
      returns: { type: 'array', items: cashReturn },
    },
  },
};

/** The nine operations of P7.CSO.01 – 06 and P7.CRT.01 – 03 (OpenAPI Part 7): `<method> <path>` → operationId. */
export const CASH_OUT_OPERATIONS: Record<string, string> = {
  'get /cash-outs': 'cashOutList',
  'post /cash-outs': 'cashOutCreate',
  'get /cash-outs/to-be-returned': 'cashOutToBeReturned',
  'get /cash-outs/{id}': 'cashOutGet',
  'patch /cash-outs/{id}': 'cashOutUpdate',
  'post /cash-outs/{id}/cancel': 'cashOutCancel',
  'get /cash-returns': 'cashReturnList',
  'post /cash-outs/{id}/returns': 'cashReturnCreate',
  'post /cash-returns/{id}/cancel': 'cashReturnCancel',
};
