import { z } from 'zod';

import { wireDate } from '../schemas/wire.js';

// The queries of the four dashboard endpoints (add-dashboards task 1.1 · P8.DSH.01 – 04). A request schema, so a
// plain z.object: an unknown member is stripped (CG-API-03). `date` is a Myanmar calendar date (D-PLT-15); a value
// that is not one fails as `invalid_format` on `date` (400 `validation`), a future date is the service's 422.

/** P8.DSH.01 `GET /v1/dashboard/overview?branch_id=&date=`. */
export const dashboardOverviewQuerySchema = z.object({
  branch_id: z.uuid().optional(),
  date: wireDate.optional(),
});

/** P8.DSH.02 `GET /v1/dashboard/attention?branch_id=`. */
export const dashboardAttentionQuerySchema = z.object({
  branch_id: z.uuid().optional(),
});

/** P8.DSH.03 `GET /v1/dashboard/me?date=`. */
export const dashboardMeQuerySchema = z.object({
  date: wireDate.optional(),
});

export type DashboardOverviewQuery = z.infer<typeof dashboardOverviewQuerySchema>;
export type DashboardAttentionQuery = z.infer<typeof dashboardAttentionQuerySchema>;
export type DashboardMeQuery = z.infer<typeof dashboardMeQuerySchema>;
