import { Injectable } from '@nestjs/common';
import { type DashboardMeQuery, type MyDashboard, myDashboardSchema } from '@point/shared';

import { DashboardRegistry, type MyDaySection } from './dashboard-registry.js';
import { DashboardRunner } from './dashboard-runner.js';

// GET /v1/dashboard/me (P8.DSH.03 · D-DSH-03 · API-PERM-04 · AD-PERM-05 · D5): the caller's own day. There is no
// employee id parameter anywhere — every section reads `ctx.employeeId`, the signed-in caller's own. A section whose
// supplier is not registered keeps its empty value (`[]`, `0`, `null`; `earnings_visible` false) — reading 1 and 7.
const EMPTY = {
  shifts_today: [],
  upcoming_bookings: [],
  completed_today_count: 0,
  unread_notifications: 0,
  pending: { leave_requests: 0, discount_requests: 0 },
  earnings_visible: false,
  earnings: null,
} satisfies MyDaySection;

@Injectable()
export class MyDayService {
  constructor(
    private readonly registry: DashboardRegistry,
    private readonly runner: DashboardRunner,
  ) {}

  answer(query: DashboardMeQuery): Promise<MyDashboard> {
    return this.runner.run(query.date, async ({ ctx, generatedAt }) => {
      let answer: MyDaySection = { ...EMPTY };
      for (const section of this.registry.sections()) {
        const part = await section.compute(ctx, ctx.date);
        // `pending` holds the leave count of one supplier and the discount count of another: merged key by key.
        answer = { ...answer, ...part, pending: { ...answer.pending, ...part.pending } };
      }
      return myDashboardSchema.parse({ date: ctx.date, ...answer, generated_at: generatedAt });
    });
  }
}
