// The closing schemas of add-daily-closing as OpenAPI Part 7 writes them — copied on 30/Nov/2026 from
// point-sdd docs/api/openapi/part7-finance-closing.yaml v1.2.0 (components.schemas `ClosingDraft`,
// `ClosingClose`, `DailyClosing`, `ClosingListItem`, `VerificationItem`, `OpenSale`, `CashRefundLine`).
// CI does not check out point-sdd, so the copy lives here, as for Part 2 – 5. Only members, types, formats,
// enums and required lists are kept. `Warning` is the shared schema (part2-4-contract.ts); the movement
// schemas of #67 / #70 are not on `main` and stand as `{ type: 'object' }` (CLOSING_STUBS).

const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };
const dateTime = { type: 'string', format: 'date-time' };
const int = { type: 'integer' };
const nullable = (schema: Record<string, unknown>) => ({ ...schema, type: [schema.type, 'null'] });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const refArray = (name: string) => ({ type: 'array', items: ref(name) });
const named = (idKey: string) => ({
  oneOf: [
    {
      type: 'object',
      required: [idKey, 'display_name'],
      properties: { [idKey]: uuid, display_name: { type: 'string' } },
    },
    { type: 'null' },
  ],
});
const userRef = named('user_id');
const reasons = {
  opening_difference_reason: nullable({ type: 'string' }),
  cash_difference_reason: nullable({ type: 'string' }),
  unverified_reason: nullable({ type: 'string' }),
  notes: nullable({ type: 'string' }),
  expected_updated_at: nullable(dateTime),
};

export const CLOSING_SCHEMAS: Record<string, Record<string, unknown>> = {
  ClosingDraft: {
    type: 'object',
    required: ['opening_cash_amount'],
    properties: { opening_cash_amount: int, counted_cash_amount: nullable(int), ...reasons },
  },
  ClosingClose: {
    type: 'object',
    required: [
      'opening_cash_amount',
      'counted_cash_amount',
      'expected_cash_amount',
      'unverified_payment_count',
    ],
    properties: {
      opening_cash_amount: int,
      counted_cash_amount: int,
      expected_cash_amount: int,
      unverified_payment_count: int,
      ...reasons,
    },
  },
  VerificationItem: {
    type: 'object',
    required: [
      'payment_id',
      'sale_id',
      'received_at',
      'amount',
      'payment_method',
      'collected_by',
      'verified_at',
      'verified_after_close',
    ],
    properties: {
      payment_id: uuid,
      sale_id: uuid,
      receipt_number: nullable({ type: 'string' }),
      received_at: dateTime,
      amount: int,
      external_reference: nullable({ type: 'string' }),
      payment_method: {
        type: 'object',
        required: ['code', 'name_mm', 'is_cash'],
        properties: {
          id: uuid,
          code: { type: 'string' },
          name_mm: { type: 'string' },
          name_en: nullable({ type: 'string' }),
          is_cash: { type: 'boolean' },
          requires_verification: { type: 'boolean' },
        },
      },
      collected_by: {
        type: 'object',
        required: ['id', 'display_name'],
        properties: { id: uuid, display_name: { type: 'string' } },
      },
      verified_at: nullable(dateTime),
      verified_by: userRef,
      verified_after_close: { type: 'boolean' },
    },
  },
  OpenSale: {
    type: 'object',
    required: ['sale_id', 'is_late_entry', 'total_amount', 'paid_amount'],
    properties: {
      sale_id: uuid,
      visit_id: nullable(uuid),
      performer: named('id'),
      started_at: nullable(dateTime),
      is_late_entry: { type: 'boolean' },
      total_amount: int,
      paid_amount: int,
    },
  },
  CashRefundLine: {
    type: 'object',
    required: ['refund_id', 'refund_receipt_number', 'kind', 'amount', 'refunded_at'],
    properties: {
      refund_id: uuid,
      refund_receipt_number: { type: 'string' },
      kind: { type: 'integer', enum: [1, 2] },
      amount: int,
      refunded_at: dateTime,
    },
  },
  DailyClosing: {
    type: 'object',
    required: [
      'branch_id',
      'business_date',
      'exists',
      'status',
      'source',
      'needs_closing',
      'opening',
      'components',
      'expected_cash_amount',
      'counted_cash_amount',
      'cash_difference_amount',
      'tolerance_amount',
      'difference_state',
      'noncash',
      'movements',
      'checks',
      'reopen_count',
      'actions',
      'warnings',
    ],
    properties: {
      branch_id: uuid,
      business_date: date,
      exists: { type: 'boolean' },
      status: { type: 'integer', enum: [1, 2] },
      source: { type: 'string', enum: ['live', 'snapshot'] },
      needs_closing: { type: 'boolean' },
      opening: {
        type: 'object',
        required: [
          'opening_cash_amount',
          'prefill_amount',
          'previous_closing',
          'matches_previous',
          'opening_difference_reason',
        ],
        properties: {
          opening_cash_amount: int,
          prefill_amount: int,
          previous_closing: {
            oneOf: [
              {
                type: 'object',
                required: ['business_date', 'counted_cash_amount'],
                properties: { business_date: date, counted_cash_amount: int },
              },
              { type: 'null' },
            ],
          },
          matches_previous: { type: ['boolean', 'null'] },
          opening_difference_reason: nullable({ type: 'string' }),
        },
      },
      components: {
        type: 'object',
        required: [
          'cash_sales_amount',
          'cash_sales_count',
          'cash_refunds_amount',
          'cash_outs_amount',
          'cash_returns_amount',
          'cash_manual_incomes_amount',
        ],
        properties: {
          cash_sales_amount: int,
          cash_sales_count: int,
          cash_refunds_amount: int,
          cash_outs_amount: int,
          cash_returns_amount: int,
          cash_manual_incomes_amount: int,
        },
      },
      expected_cash_amount: int,
      counted_cash_amount: nullable(int),
      cash_difference_amount: nullable(int),
      cash_difference_reason: nullable({ type: 'string' }),
      tolerance_amount: int,
      difference_state: {
        type: ['string', 'null'],
        enum: ['balanced', 'within_tolerance', 'beyond_tolerance', null],
      },
      noncash: {
        type: 'object',
        required: [
          'expected_amount',
          'verified_amount',
          'unverified_payment_count',
          'verified_after_close_count',
          'unverified_now_count',
          'items',
        ],
        properties: {
          expected_amount: int,
          verified_amount: int,
          unverified_payment_count: int,
          verified_after_close_count: int,
          unverified_now_count: int,
          items: refArray('VerificationItem'),
        },
      },
      unverified_reason: nullable({ type: 'string' }),
      movements: {
        type: 'object',
        required: ['cash_outs', 'cash_returns', 'cash_incomes', 'cash_refunds'],
        properties: {
          cash_outs: refArray('CashOutListItem'),
          cash_returns: refArray('CashReturn'),
          cash_incomes: refArray('ManualIncomeListItem'),
          cash_refunds: refArray('CashRefundLine'),
        },
      },
      checks: {
        type: 'object',
        required: [
          'open_sales',
          'previous_open_dates',
          'pending_discount_requests',
          'pending_cash_incomes',
        ],
        properties: {
          open_sales: refArray('OpenSale'),
          previous_open_dates: { type: 'array', items: date },
          pending_discount_requests: int,
          pending_cash_incomes: int,
        },
      },
      notes: nullable({ type: 'string' }),
      closed_at: nullable(dateTime),
      closed_by: userRef,
      reopen_count: int,
      last_reopened_at: nullable(dateTime),
      last_reopened_by: userRef,
      last_reopen_reason: nullable({ type: 'string' }),
      actions: {
        type: 'object',
        required: ['can_save', 'can_close', 'can_reopen', 'can_verify'],
        properties: {
          can_save: { type: 'boolean' },
          can_close: { type: 'boolean' },
          can_reopen: { type: 'boolean' },
          can_verify: { type: 'boolean' },
        },
      },
      warnings: refArray('Warning'),
      updated_at: nullable(dateTime),
    },
  },
  ClosingListItem: {
    type: 'object',
    required: ['branch_id', 'business_date', 'exists', 'status', 'needs_closing', 'reopen_count'],
    properties: {
      branch_id: uuid,
      business_date: date,
      exists: { type: 'boolean' },
      status: { type: 'integer', enum: [1, 2] },
      needs_closing: { type: 'boolean' },
      expected_cash_amount: nullable(int),
      counted_cash_amount: nullable(int),
      cash_difference_amount: nullable(int),
      beyond_tolerance: { type: ['boolean', 'null'] },
      noncash_expected_amount: nullable(int),
      noncash_verified_amount: nullable(int),
      unverified_payment_count: nullable(int),
      reopen_count: int,
      closed_at: nullable(dateTime),
      closed_by: userRef,
    },
  },
};

/** What a `$ref` to a schema of #67 / #70 stands for until they merge. */
export const CLOSING_STUBS: Record<string, Record<string, unknown>> = {
  CashOutListItem: { type: 'object' },
  CashReturn: { type: 'object' },
  ManualIncomeListItem: { type: 'object' },
};
