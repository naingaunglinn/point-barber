import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';

// add-dashboards task 1.6 — `dashboardOverview`, `dashboardAttention`, `dashboardMe`, `approvalCounts` and the four DTOs
// equal OpenAPI Part 8 1.7.0 (API Part 8 P8.DSH.01 – 04 · API-META-01 · CG-API-08). Part 8 lives in point-sdd, which CI
// does not check out, so the members are copied here from docs/api/openapi/part8-platform.yaml components.schemas
// DashboardOverview / AttentionItem / MyDashboard / ApprovalCounts and the four paths.

type Schema = Record<string, unknown>;

const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };
const dateTime = { type: 'string', format: 'date-time' };
const nullableObject = { type: ['object', 'null'] };
const link = {
  type: 'object',
  required: ['path', 'query'],
  properties: { path: { type: 'string' }, query: { type: 'object' } },
};

const TILE_KEYS = [
  'revenue_today',
  'revenue_month',
  'service_visits_today',
  'avg_per_visit_month',
  'branch_comparison_month',
  'top_barbers_month',
  'bookings_today',
  'online_bookings_month',
  'returning_rate_month',
  'attendance_today',
  'low_stock_count',
  'expenses_month',
  'net_profit_month',
];
const CARD_KEYS = [
  'open_visits',
  'discount_requests_pending',
  'expenses_pending',
  'incomes_pending',
  'leave_pending',
  'attendance_exceptions_open',
  'kbzpay_unverified_today',
  'days_not_closed',
  'transfers_in_transit',
  'low_stock',
  'negative_stock',
  'stock_counts_in_progress',
  'must_return_outstanding',
  'payroll_unpaid',
  'purchases_to_post',
  'jobs_failing',
  'backups',
];

const PART8: Record<string, Schema> = {
  DashboardOverview: {
    type: 'object',
    required: ['scope', 'date', 'tiles', 'generated_at'],
    properties: {
      scope: {
        type: 'object',
        required: ['branch_id', 'branch_ids'],
        properties: {
          branch_id: { type: ['string', 'null'], format: 'uuid' },
          branch_ids: { type: 'array', items: uuid },
        },
      },
      date,
      tiles: {
        type: 'array',
        items: {
          type: 'object',
          required: ['key', 'report_key', 'value', 'unit', 'comparison', 'as_of', 'link'],
          properties: {
            key: { type: 'string', enum: TILE_KEYS },
            report_key: { type: 'string' },
            value: {
              oneOf: [
                { type: ['number', 'null'] },
                { type: 'object' },
                { type: 'array', items: { type: 'object' } },
              ],
            },
            unit: { type: 'string', enum: ['money', 'count', 'percent'] },
            comparison: {
              oneOf: [
                {
                  type: 'object',
                  required: ['previous_value', 'change_percent', 'previous_from', 'previous_to'],
                  properties: {
                    previous_value: { type: ['number', 'null'] },
                    change_percent: { type: ['number', 'null'] },
                    previous_from: date,
                    previous_to: date,
                  },
                },
                { type: 'null' },
              ],
            },
            as_of: dateTime,
            link: {
              type: 'object',
              required: ['report_key', 'query'],
              properties: { report_key: { type: 'string' }, query: { type: 'object' } },
            },
          },
        },
      },
      generated_at: dateTime,
    },
  },
  AttentionItem: {
    type: 'object',
    required: ['key', 'count', 'link'],
    properties: {
      key: { type: 'string', enum: CARD_KEYS },
      count: { type: 'integer' },
      amount: { type: ['integer', 'null'] },
      link,
    },
  },
  MyDashboard: {
    type: 'object',
    required: [
      'date',
      'shifts_today',
      'upcoming_bookings',
      'completed_today_count',
      'unread_notifications',
      'pending',
      'earnings_visible',
      'earnings',
      'generated_at',
    ],
    properties: {
      date,
      branch_id: { type: ['string', 'null'], format: 'uuid' },
      clock: nullableObject,
      shifts_today: { type: 'array', items: { type: 'object' } },
      current_visit: nullableObject,
      next_booking: nullableObject,
      upcoming_bookings: { type: 'array', items: { type: 'object' } },
      completed_today_count: { type: 'integer' },
      unread_notifications: { type: 'integer' },
      pending: {
        type: 'object',
        required: ['leave_requests', 'discount_requests'],
        properties: {
          leave_requests: { type: 'integer' },
          discount_requests: { type: 'integer' },
        },
      },
      earnings_visible: { type: 'boolean' },
      earnings: {
        oneOf: [
          {
            type: 'object',
            required: ['today_sales_amount', 'month_sales_amount', 'note'],
            properties: {
              today_sales_amount: { type: 'integer' },
              month_sales_amount: { type: 'integer' },
              commission_estimate_amount: { type: ['integer', 'null'] },
              note: { type: 'string', enum: ['final_at_month_end', 'final', 'no_plan'] },
            },
          },
          { type: 'null' },
        ],
      },
      generated_at: dateTime,
    },
  },
  ApprovalCounts: {
    type: 'object',
    required: ['total', 'items'],
    properties: {
      total: { type: 'integer' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          required: ['type', 'count', 'link'],
          properties: {
            type: {
              type: 'string',
              enum: [
                'discount_requests',
                'leave',
                'expenses',
                'incomes',
                'attendance_exceptions',
                'purchase_posts',
              ],
            },
            count: { type: 'integer' },
            link,
          },
        },
      },
    },
  },
};

interface Operation {
  readonly operationId?: string;
  readonly parameters?: readonly { readonly name: string; readonly in: string }[];
}

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;
const paths = document.paths as Record<string, Record<string, Operation>>;

describe('add-dashboards task 1.6 — the four DTOs = OpenAPI Part 8 1.7.0', () => {
  it.each(Object.keys(PART8))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(PART8[name] as Schema, generated[name] as Schema, name);
  });
});

describe('add-dashboards task 1.6 — the four operations', () => {
  it.each([
    ['/dashboard/overview', 'dashboardOverview', ['branch_id', 'date']],
    ['/dashboard/attention', 'dashboardAttention', ['branch_id']],
    ['/dashboard/me', 'dashboardMe', ['date']],
    ['/approvals/counts', 'approvalCounts', []],
  ])('%s is %s and takes %j', (path, operationId, parameters) => {
    const operation = paths[path]?.get;
    expect(operation?.operationId).toBe(operationId);
    expect(operation?.parameters?.map((parameter) => parameter.name) ?? []).toStrictEqual(
      parameters,
    );
  });

  it('are reads: nothing writes a dashboard (reading 9)', () => {
    for (const path of [
      '/dashboard/overview',
      '/dashboard/attention',
      '/dashboard/me',
      '/approvals/counts',
    ]) {
      expect(Object.keys(paths[path] ?? {})).toStrictEqual(['get']);
    }
  });
});
