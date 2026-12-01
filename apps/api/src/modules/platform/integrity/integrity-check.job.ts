import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from 'pino';

import { LOGGER } from '../../../common/logging/logger.js';
import { BucketCheck } from './bucket-check.js';
import { ReferenceCheck } from './reference-check.js';
import type { ReferenceCounts } from './reference-targets.js';

export const INTEGRITY_CHECK_WEEKLY = 'integrity.check_weekly';

export interface IntegrityReport {
  readonly attachments: ReferenceCounts & { readonly object_missing: number };
  readonly audit_events: ReferenceCounts;
  readonly notifications: ReferenceCounts;
  readonly objects_without_row: number;
  /** At most REPORT_ID_CAP ids per count; the counts above are exact. */
  readonly findings: Record<string, string[]>;
}

// `integrity.check_weekly` (add-jobs-panel design D7 · ADR-002 · JP7): a read-only report. Findings go to
// one log line (`warn` with findings, `info` without) and to the job output; the job ends `completed` even
// with findings and raises no notification. An error of the database or the bucket throws, so pg-boss
// retries it and `failures_24h` counts the fourth failure.
@Injectable()
export class IntegrityCheck {
  constructor(
    private readonly references: ReferenceCheck,
    private readonly bucket: BucketCheck,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async run(): Promise<IntegrityReport> {
    const references = await this.references.run();
    const bucket = await this.bucket.run();
    const report: IntegrityReport = {
      attachments: { ...references.counts.attachments, object_missing: bucket.object_missing },
      audit_events: references.counts.audit_events,
      notifications: references.counts.notifications,
      objects_without_row: bucket.objects_without_row,
      findings: { ...references.findings, ...bucket.findings },
    };
    const found = Object.keys(report.findings).length > 0;
    // Ids and counts only (CG-OBS-03).
    this.log[found ? 'warn' : 'info'](
      { job: INTEGRITY_CHECK_WEEKLY, ...report },
      'integrity check',
    );
    return report;
  }
}
