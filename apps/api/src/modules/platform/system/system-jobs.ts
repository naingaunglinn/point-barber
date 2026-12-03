import { Injectable } from '@nestjs/common';
import {
  JOB_CATALOGUE,
  JOB_NAMES,
  type SystemBackup,
  type SystemJobItem,
  type SystemJobs as SystemJobsAnswer,
  toMmtIso,
} from '@point/shared';

import { Jobs } from '../jobs/jobs.service.js';
import { BackupStatus } from './backup-status.js';

// The answer of GET /v1/system/jobs (P1.SYS.05 · add-jobs-panel design D4): the catalogue gives the
// 18 items and their order, Jobs.status the numbers, BackupStatus the three backup kinds. A job with no
// row in pg-boss answers zeros and no time (owner JP1); a member with no value is left out (JP3).
@Injectable()
export class SystemJobs {
  constructor(
    private readonly jobs: Jobs,
    private readonly backups: BackupStatus,
  ) {}

  async list(now: Date): Promise<SystemJobsAnswer> {
    const [statuses, backups] = await Promise.all([
      this.jobs.status(JOB_NAMES, now),
      this.backups.summary(),
    ]);
    const items = JOB_NAMES.map((name): SystemJobItem => {
      const status = statuses.find((candidate) => candidate.name === name);
      const cron = JOB_CATALOGUE[name].cron;
      return {
        name,
        ...(cron.length === 0 ? {} : { schedule: cron.join(' | ') }),
        ...(status?.last_success_at ? { last_success_at: toMmtIso(status.last_success_at) } : {}),
        ...(status?.last_failure_at ? { last_failure_at: toMmtIso(status.last_failure_at) } : {}),
        failures_24h: status?.failures_24h ?? 0,
        queued: status?.queued ?? 0,
      };
    });
    return {
      items,
      backups: backups.map((backup): SystemBackup => ({
        kind: backup.kind,
        ...(backup.last_success_at ? { last_success_at: toMmtIso(backup.last_success_at) } : {}),
        ...(backup.last_failure_at ? { last_failure_at: toMmtIso(backup.last_failure_at) } : {}),
      })),
    };
  }
}
