import { z } from 'zod';

import { wireAmount, wireDate, wireDateTime } from '../schemas/wire.js';
import { APPROVAL_TYPE_KEYS, DASHBOARD_CARD_KEYS, DASHBOARD_TILE_KEYS } from './keys.js';

// The response shapes of the four dashboard endpoints (add-dashboards task 1.1 · API Part 8 §18 / OpenAPI
// `DashboardOverview` · `AttentionItem` · `MyDashboard` · `ApprovalCounts`). The members of the object-valued
// tiles and of the *My day* sections are the suppliers' own; they are open objects here, as the contract has them.

const openObject = z.record(z.string(), z.unknown());

export const dashboardComparisonSchema = z.strictObject({
  previous_value: z.number().nullable(),
  change_percent: z.number().nullable(),
  previous_from: wireDate,
  previous_to: wireDate,
});

export const dashboardTileSchema = z.strictObject({
  key: z.enum(DASHBOARD_TILE_KEYS),
  report_key: z.string(),
  value: z.union([z.number().nullable(), openObject, z.array(openObject)]),
  unit: z.enum(['money', 'count', 'percent']),
  comparison: dashboardComparisonSchema.nullable(),
  as_of: wireDateTime,
  link: z.strictObject({ report_key: z.string(), query: openObject }),
});

export const dashboardOverviewSchema = z.strictObject({
  scope: z.strictObject({
    branch_id: z.uuid().nullable(),
    branch_ids: z.array(z.uuid()),
  }),
  date: wireDate,
  tiles: z.array(dashboardTileSchema),
  generated_at: wireDateTime,
});

const linkSchema = z.strictObject({ path: z.string(), query: openObject });

export const attentionItemSchema = z.strictObject({
  key: z.enum(DASHBOARD_CARD_KEYS),
  count: z.int().min(0),
  amount: wireAmount.nullable().optional(),
  link: linkSchema,
});

export const dashboardAttentionSchema = z.strictObject({
  items: z.array(attentionItemSchema),
  generated_at: wireDateTime,
});

export const myDashboardSchema = z.strictObject({
  date: wireDate,
  branch_id: z.uuid().nullable().optional(),
  clock: openObject.nullable().optional(),
  shifts_today: z.array(openObject),
  current_visit: openObject.nullable().optional(),
  next_booking: openObject.nullable().optional(),
  upcoming_bookings: z.array(openObject).max(5),
  completed_today_count: z.int().min(0),
  unread_notifications: z.int().min(0),
  pending: z.strictObject({
    leave_requests: z.int().min(0),
    discount_requests: z.int().min(0),
  }),
  earnings_visible: z.boolean(),
  earnings: z
    .strictObject({
      today_sales_amount: wireAmount,
      month_sales_amount: wireAmount,
      commission_estimate_amount: wireAmount.nullable().optional(),
      note: z.enum(['final_at_month_end', 'final', 'no_plan']),
    })
    .nullable(),
  generated_at: wireDateTime,
});

export const approvalCountsSchema = z.strictObject({
  total: z.int().min(0),
  items: z.array(
    z.strictObject({
      type: z.enum(APPROVAL_TYPE_KEYS),
      count: z.int().min(0),
      link: linkSchema,
    }),
  ),
});

export type DashboardComparison = z.infer<typeof dashboardComparisonSchema>;
export type DashboardTile = z.infer<typeof dashboardTileSchema>;
export type DashboardOverview = z.infer<typeof dashboardOverviewSchema>;
export type AttentionItem = z.infer<typeof attentionItemSchema>;
export type DashboardAttention = z.infer<typeof dashboardAttentionSchema>;
export type MyDashboard = z.infer<typeof myDashboardSchema>;
export type ApprovalCounts = z.infer<typeof approvalCountsSchema>;
