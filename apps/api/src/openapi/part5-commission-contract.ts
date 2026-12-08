// The commission schemas of add-commission-plans as OpenAPI Part 5 writes them — copied on 30/Nov/2026 from
// point-sdd docs/api/openapi/part5-commission-payroll-attendance.yaml (components.schemas `CommissionPlan`,
// `CommissionPlanCreate`, `CommissionPlanUpdate`, `CommissionPlanNewVersion`, `PlanAssignment`,
// `PlanAssignmentCreate`, `PlanAssignmentUpdate`, `CommissionPreviewItem`). CI does not check out
// point-sdd, so the copy lives here, as for Part 2 – 4 (part2-4-contract.ts). Only the members, types,
// formats, enums and required lists are kept.

const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };
const dateTime = { type: 'string', format: 'date-time' };
const integer = { type: 'integer' };
const nullable = (schema: Record<string, unknown>) => ({ ...schema, type: [schema.type, 'null'] });
const status = { type: 'integer', enum: [0, 1] };
const employee = {
  type: 'object',
  required: ['id', 'display_name'],
  properties: {
    id: uuid,
    display_name: { type: 'string' },
    employee_code: nullable({ type: 'string' }),
  },
};
const tierIn = {
  type: 'object',
  required: ['from_amount', 'rate_percent'],
  properties: {
    from_amount: integer,
    to_amount: nullable(integer),
    rate_percent: { type: 'number' },
  },
};
const tiersIn = { type: 'array', items: tierIn };
const names = { name_mm: { type: 'string' }, name_en: nullable({ type: 'string' }) };
const description = nullable({ type: 'string' });

const planAssignment = {
  type: 'object',
  required: [
    'id',
    'employee',
    'commission_plan',
    'branch_id',
    'effective_from',
    'effective_to',
    'assigned_by',
    'used',
    'created_at',
    'updated_at',
  ],
  properties: {
    id: uuid,
    employee,
    commission_plan: {
      type: 'object',
      required: ['id', 'name_mm'],
      properties: { id: uuid, ...names },
    },
    branch_id: nullable(uuid),
    effective_from: date,
    effective_to: nullable(date),
    assigned_by: {
      type: 'object',
      required: ['user_id', 'display_name'],
      properties: { user_id: uuid, display_name: { type: 'string' } },
    },
    note: nullable({ type: 'string' }),
    used: { type: 'boolean' },
    created_at: dateTime,
    updated_at: dateTime,
  },
};

export const COMMISSION_SCHEMAS: Record<string, Record<string, unknown>> = {
  CommissionPlan: {
    type: 'object',
    required: [
      'id',
      'name_mm',
      'status',
      'tiers',
      'in_use',
      'active_assignment_count',
      'created_at',
      'updated_at',
    ],
    properties: {
      id: uuid,
      ...names,
      description_mm: description,
      status,
      archived_at: nullable(dateTime),
      tiers: {
        type: 'array',
        items: {
          type: 'object',
          required: ['tier_order', 'from_amount', 'to_amount', 'rate_percent'],
          properties: {
            tier_order: integer,
            from_amount: integer,
            to_amount: nullable(integer),
            rate_percent: { type: 'number' },
          },
        },
      },
      in_use: { type: 'boolean' },
      active_assignment_count: integer,
      assignments: { type: 'array', items: planAssignment },
      created_at: dateTime,
      updated_at: dateTime,
    },
  },
  CommissionPlanCreate: {
    type: 'object',
    required: ['name_mm', 'tiers'],
    properties: { ...names, description_mm: description, tiers: tiersIn },
  },
  CommissionPlanUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      ...names,
      description_mm: description,
      status,
      tiers: tiersIn,
      expected_updated_at: dateTime,
    },
  },
  CommissionPlanNewVersion: {
    type: 'object',
    required: [],
    properties: { ...names, tiers: tiersIn },
  },
  PlanAssignment: planAssignment,
  PlanAssignmentCreate: {
    type: 'object',
    required: ['employee_id', 'commission_plan_id', 'effective_from'],
    properties: {
      employee_id: uuid,
      commission_plan_id: uuid,
      branch_id: nullable(uuid),
      effective_from: date,
      effective_to: nullable(date),
      note: nullable({ type: 'string' }),
    },
  },
  PlanAssignmentUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      effective_to: nullable(date),
      note: nullable({ type: 'string' }),
      commission_plan_id: uuid,
      branch_id: nullable(uuid),
      expected_updated_at: dateTime,
    },
  },
  CommissionPreviewItem: {
    type: 'object',
    required: [
      'employee',
      'assignment_id',
      'window_from',
      'window_to',
      'commissionable_amount',
      'commission_amount',
      'effective_rate_percent',
      'tier_breakdown',
      'reversal_amount',
    ],
    properties: {
      employee,
      assignment_id: uuid,
      branch_id: nullable(uuid),
      window_from: date,
      window_to: date,
      commissionable_amount: integer,
      commission_amount: integer,
      effective_rate_percent: { type: 'number' },
      tier_breakdown: {
        type: 'array',
        items: {
          type: 'object',
          required: [
            'tier_order',
            'from_amount',
            'rate_percent',
            'base_amount',
            'commission_amount',
          ],
          properties: {
            tier_order: integer,
            from_amount: integer,
            to_amount: nullable(integer),
            rate_percent: { type: 'number' },
            base_amount: integer,
            commission_amount: integer,
          },
        },
      },
      reversal_amount: integer,
    },
  },
  // add-commission-estimate — `MyEarnings` (P5.CMS.02), copied on 08/Dec/2026 from the same file. The OpenAPI `required`
  // lists six members; the four nullable ones are always present and the consolidation adds them (proposal, edit 1).
  MyEarnings: {
    type: 'object',
    required: [
      'month',
      'today_sales_amount',
      'month_sales_amount',
      'commissionable_amount',
      'no_plan',
      'note',
    ],
    properties: {
      month: { type: 'string' },
      today_sales_amount: integer,
      month_sales_amount: integer,
      commissionable_amount: integer,
      commission_estimate_amount: nullable(integer),
      current_tier: nullable({
        type: 'object',
        required: ['from_amount', 'rate_percent'],
        properties: {
          from_amount: integer,
          to_amount: nullable(integer),
          rate_percent: { type: 'number' },
        },
      }),
      next_tier: nullable({
        type: 'object',
        required: ['from_amount', 'rate_percent', 'remaining_amount'],
        properties: {
          from_amount: integer,
          rate_percent: { type: 'number' },
          remaining_amount: integer,
        },
      }),
      no_plan: { type: 'boolean' },
      final: nullable({
        type: 'object',
        required: ['commission_amount', 'entry_id'],
        properties: { commission_amount: integer, entry_id: uuid },
      }),
      note: { type: 'string', enum: ['final_at_month_end'] },
    },
  },
};

/**
 * The twelve operations of P5.COM.01 – 07, P5.CPA.01 – 04 and P5.CMS.01 (OpenAPI Part 5): `<method> <path>`
 * → operationId. Their paths are added with the controllers (A2 – A6).
 */
export const COMMISSION_OPERATIONS: Record<string, string> = {
  'get /commission-plans': 'commissionPlanList',
  'post /commission-plans': 'commissionPlanCreate',
  'get /commission-plans/{id}': 'commissionPlanGet',
  'patch /commission-plans/{id}': 'commissionPlanUpdate',
  'post /commission-plans/{id}/new-version': 'commissionPlanNewVersion',
  'post /commission-plans/{id}/archive': 'commissionPlanArchive',
  'post /commission-plans/{id}/restore': 'commissionPlanRestore',
  'get /employee-commission-plans': 'planAssignmentList',
  'post /employee-commission-plans': 'planAssignmentCreate',
  'patch /employee-commission-plans/{id}': 'planAssignmentUpdate',
  'post /employee-commission-plans/{id}/withdraw': 'planAssignmentWithdraw',
  'get /commission/preview': 'commissionPreview',
  'get /me/earnings': 'myEarnings',
};
