import { Injectable } from '@nestjs/common';
import { DASHBOARD_CARD_GATES, JOB_NAMES } from '@point/shared';

import { Clock } from '../../../../common/clock/clock.js';
import { Jobs } from '../../jobs/jobs.service.js';
import { DashboardRegistry } from '../dashboard-registry.js';

// The jobs card (add-dashboards task 5.4 · design D2 · DS7 · supplier #80 P1.SYS.05): the jobs with `failures_24h` ≥ 1,
// from the same `Jobs.status` the *Settings › Jobs* panel reads (`SystemJobs`), so the card and the panel agree. Company
// scope: jobs belong to no branch (`settings.view⁺`, `company`).
@Injectable()
export class JobsDashboard {
  constructor(
    private readonly jobs: Jobs,
    private readonly clock: Clock,
  ) {}

  register(registry: DashboardRegistry): void {
    registry.registerCard({
      key: 'jobs_failing',
      gate: DASHBOARD_CARD_GATES.jobs_failing,
      count: async () =>
        (await this.jobs.status(JOB_NAMES, this.clock.now())).filter(
          (status) => status.failures_24h >= 1,
        ).length,
      link: () => ({ path: '/settings/jobs', query: {} }),
    });
  }
}
