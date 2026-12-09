import { Injectable } from '@nestjs/common';
import { VisitStatus } from '@point/shared';

import type { DashboardRegistry } from '../../platform/index.js';
import { SaleViewers } from '../../sales/index.js';
import { VisitsRepository } from '../repositories/visits.repository.js';
import { Visits } from '../visits/visits.js';

// What `delivery` puts on *My day* (add-dashboards task 2.1 · design D2 · supplier #4 · reading 8): the caller's
// current visit (STARTED — a "now" value, null for another date) and how many visits they performed that were
// FINISHED on the date. Only the caller's own employee is read.
@Injectable()
export class DeliveryDashboard {
  constructor(
    private readonly visits: Visits,
    private readonly rows: VisitsRepository,
    private readonly viewers: SaleViewers,
  ) {}

  register(registry: DashboardRegistry): void {
    registry.registerSection({
      name: 'delivery',
      compute: async (ctx, date) => {
        const employeeId = ctx.employeeId;
        if (employeeId === undefined) return {};
        const finished = await this.rows.finishedCount(ctx.tx, employeeId, date);
        if (date !== ctx.today) return { completed_today_count: finished, current_visit: null };
        const open = await this.visits.mine(await this.viewers.current(), {
          statuses: [VisitStatus.STARTED],
        });
        const [first] = open.items;
        return {
          completed_today_count: finished,
          current_visit: first === undefined ? null : { ...first },
        };
      },
    });
  }
}
