import { Injectable } from '@nestjs/common';

import type { DashboardRegistry } from '../../platform/index.js';
import { Earnings } from '../earnings/earnings.js';
import { OwnEarningsGate } from '../own-earnings-gate.js';

// The *My day* earnings section (add-dashboards task 5.6 · design D5 · D-DSH-03 · AD-PERM-05 · P5.CMS.02), registered
// by `commission` at module start so that `platform` never imports it (people → platform, no cycle). The flag is
// `OwnEarningsGate.isOn` of the caller's own employee — the one function `/me` agrees with — and the figures are
// `Earnings.forDashboard`, which answers `null` while the flag is OFF and reads only that employee's own sales. Until
// this section registers the dashboard answers `earnings_visible = false` and `earnings = null` (reading 1).
@Injectable()
export class CommissionDashboard {
  constructor(
    private readonly gate: OwnEarningsGate,
    private readonly earnings: Earnings,
  ) {}

  register(registry: DashboardRegistry): void {
    registry.registerSection({
      name: 'commission',
      compute: async (ctx, date) => {
        const employeeId = ctx.employeeId;
        if (employeeId === undefined || !(await this.gate.isOn(employeeId))) {
          return { earnings_visible: false, earnings: null };
        }
        return {
          earnings_visible: true,
          earnings: await this.earnings.forDashboard(ctx.tx, employeeId, date),
        };
      },
    });
  }
}
