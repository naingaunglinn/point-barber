import { Controller, Get } from '@nestjs/common';
import type { SystemJobs as SystemJobsAnswer } from '@point/shared';

import { CanView } from '../../../common/access/declarations.js';
import { Clock } from '../../../common/clock/clock.js';
import { SystemJobs } from './system-jobs.js';

@Controller('v1/system')
export class SystemJobsController {
  constructor(
    private readonly jobs: SystemJobs,
    private readonly clock: Clock,
  ) {}

  /**
   * P1.SYS.05 — any settings code at company scope (design D4): no audit, no idempotency; a branch-scope
   * holder is refused `company_scope_required` by the guard.
   */
  @Get('jobs')
  @CanView('settings', { level: 'private' })
  list(): Promise<SystemJobsAnswer> {
    return this.jobs.list(this.clock.now());
  }
}
