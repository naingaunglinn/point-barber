import { Controller, Get, Header } from '@nestjs/common';
import {
  type ApprovalCounts,
  type DashboardAttention,
  type DashboardAttentionQuery,
  type DashboardMeQuery,
  type DashboardOverview,
  type DashboardOverviewQuery,
  type MyDashboard,
  dashboardAttentionQuerySchema,
  dashboardMeQuerySchema,
  dashboardOverviewQuerySchema,
} from '@point/shared';

import { Staff } from '../../../common/access/declarations.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { ApprovalCountsService } from './approval-counts.service.js';
import { AttentionService } from './attention.service.js';
import { MyDayService } from './my-day.service.js';
import { OverviewService } from './overview.service.js';

// P8.DSH.01 – 04 (add-dashboards design D1 · D6): `@Staff()` — open to every signed-in staff member, each tile and
// card gated by its own code inside the service (P8-RULE-16 · contract 13); a barber gets empty lists. All four are
// reads: no audit row, no event (reading 9), and nothing is cached by a shared cache (`no-store`).
@Controller('v1/dashboard')
export class DashboardsController {
  constructor(
    private readonly overview: OverviewService,
    private readonly attention: AttentionService,
    private readonly myDay: MyDayService,
  ) {}

  @Get('overview')
  @Header('Cache-Control', 'no-store')
  @Staff()
  getOverview(
    @ZQuery(dashboardOverviewQuerySchema) query: DashboardOverviewQuery,
  ): Promise<DashboardOverview> {
    return this.overview.answer(query);
  }

  @Get('attention')
  @Header('Cache-Control', 'no-store')
  @Staff()
  getAttention(
    @ZQuery(dashboardAttentionQuerySchema) query: DashboardAttentionQuery,
  ): Promise<DashboardAttention> {
    return this.attention.answer(query);
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @Staff()
  getMe(@ZQuery(dashboardMeQuerySchema) query: DashboardMeQuery): Promise<MyDashboard> {
    return this.myDay.answer(query);
  }
}

@Controller('v1/approvals')
export class ApprovalCountsController {
  constructor(private readonly counts: ApprovalCountsService) {}

  @Get('counts')
  @Header('Cache-Control', 'no-store')
  @Staff()
  getCounts(): Promise<ApprovalCounts> {
    return this.counts.answer();
  }
}
