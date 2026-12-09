import { Injectable } from '@nestjs/common';
import { DASHBOARD_CARD_GATES, PayrollRunStatus } from '@point/shared';

import { CurrentCompany } from '../../people/index.js';
import type { DashboardRegistry } from '../../platform/index.js';
import { PayrollRunsRepository } from '../repositories/payroll-runs.repository.js';

// What `payroll` puts on the attention cards (add-dashboards task 5.4 · design D2 · reading 12 · suppliers #53 · #54):
// the runs not yet PAID — status 1 – 4 (DRAFT · CALCULATED · FINALIZED · PUBLISHED), not 5 PAID and not 0 CANCELLED.
// Payroll is a company matter, so the gate is `payroll.view` at company scope (`private`): the registry never reaches
// this card for a branch assignment, and the count is the company's, whatever the branches.

const UNPAID = [
  PayrollRunStatus.DRAFT,
  PayrollRunStatus.CALCULATED,
  PayrollRunStatus.FINALIZED,
  PayrollRunStatus.PUBLISHED,
] as const;

@Injectable()
export class PayrollDashboard {
  constructor(
    private readonly company: CurrentCompany,
    private readonly runs: PayrollRunsRepository,
  ) {}

  register(registry: DashboardRegistry): void {
    registry.registerCard({
      key: 'payroll_unpaid',
      gate: DASHBOARD_CARD_GATES.payroll_unpaid,
      count: async (ctx) => this.runs.countRuns(ctx.tx, await this.company.id(ctx.tx), UNPAID),
      link: () => ({ path: '/finance/payroll-runs', query: { status: [...UNPAID] } }),
    });
  }
}
