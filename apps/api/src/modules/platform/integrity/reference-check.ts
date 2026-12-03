import { Injectable } from '@nestjs/common';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ReferenceCheckRepository } from '../repositories/reference-check.repository.js';
import {
  REFERENCE_SOURCES,
  type ReferenceCounts,
  type ReferenceReport,
  type ReferenceSource,
  referenceTargets,
} from './reference-targets.js';

// The reference check of `integrity.check_weekly` (add-jobs-panel design D7 · system design §3.1 (d) ·
// JP8): three tables hold a polymorphic `entity_type` + `entity_id` with no foreign key. For each type the
// map names, one anti-join counts the rows whose target row is missing. Report only: it writes nothing.
/** The anti-join of `audit_events` is the heaviest query; a timeout throws and the retry policy applies. */
const STATEMENT_TIMEOUT_MS = 10 * 60_000;

@Injectable()
export class ReferenceCheck {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: ReferenceCheckRepository,
  ) {}

  /** One REPEATABLE READ, READ ONLY transaction, so a row written during the run splits no two counts. */
  run(): Promise<ReferenceReport> {
    return this.runner.runSnapshot(async (tx) => {
      const targets = referenceTargets(await this.repository.tablesWithId(tx));
      const counts = {} as Record<ReferenceSource, ReferenceCounts>;
      const findings: Record<string, string[]> = {};
      for (const source of REFERENCE_SOURCES) {
        const result = await this.repository.countSource(tx, source, targets);
        counts[source.table] = result.counts;
        if (result.counts.dangling > 0) findings[`${source.table}.dangling`] = result.ids;
      }
      return { counts, findings };
    }, STATEMENT_TIMEOUT_MS);
  }
}
