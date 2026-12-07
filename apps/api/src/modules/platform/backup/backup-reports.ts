import { Injectable } from '@nestjs/common';
import {
  type BackupRunFinishBody,
  type BackupRunStartBody,
  type BackupRunView,
  BackupRunStatus,
  ErrorCode,
} from '@point/shared';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Audit } from '../audit/audit.service.js';
import { type BackupRunRow, BackupRunsRepository } from '../repositories/backup-runs.repository.js';
import { BackupRuns } from './backup-runs.js';

// P8.INT.01 – 03 — what the sidecar and the restore script report (P8-RULE-09 · API-SHAPE-02 · ADR-009;
// add-backup-restore design D2 / D4). The access is `@Internal()` (no session, no maintenance gate). A start
// is once per id; an end is idempotent by state: the same values answer 200 and write nothing, other values
// on a finished run are 409 `invalid_transition`. Every change writes one source-3 row `backup.run_report`
// with no actor; a repeat writes none. `P8.INT.02` takes only the run row (D4).

const ACTION = 'backup.run_report';
const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

@Injectable()
export class BackupReports {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: BackupRunsRepository,
    private readonly audit: Audit,
    private readonly runs: BackupRuns,
  ) {}

  /** P8.INT.01: `created` is true for a new run (201), false for the stored run of a repeat (200). */
  async start(body: BackupRunStartBody): Promise<{ run: BackupRunView; created: boolean }> {
    const created = await this.runner.run(async () => {
      const inserted = await this.repository.insert({
        id: body.id,
        kind: body.kind,
        started_at: new Date(body.started_at),
        location: body.location ?? null,
        performed_by_user_id: body.performed_by_user_id ?? null,
        reason: body.reason ?? null,
      });
      if (!inserted) {
        this.audit.skip();
        return false;
      }
      this.audit.emitSystem({
        action: ACTION,
        entity_type: 'backup_runs',
        entity_id: body.id,
        after: { kind: body.kind, status: BackupRunStatus.RUNNING },
      });
      return true;
    });
    return { run: await this.read(body.id), created };
  }

  /** P8.INT.02 */
  async finish(id: string, body: BackupRunFinishBody): Promise<BackupRunView> {
    await this.runner.run(async () => {
      const run = await this.repository.lockById(id);
      if (run === null) throw notFound();
      const message = body.error_message ?? '';
      const end = {
        status: body.status,
        finished_at: new Date(body.finished_at),
        size_bytes: body.size_bytes ?? run.size_bytes ?? undefined,
        location: body.location ?? run.location ?? undefined,
        checksum: body.checksum ?? run.checksum ?? undefined,
        error_message: message === '' ? null : message,
      };
      if (run.status !== BackupRunStatus.RUNNING) {
        if (!sameEnd(run, end)) {
          throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
            context: { status: run.status },
          });
        }
        this.audit.skip();
        return;
      }
      if (
        body.status === BackupRunStatus.SUCCESS &&
        end.finished_at.getTime() < run.started_at.getTime()
      ) {
        throw new ProblemException(ErrorCode.VALIDATION, 400, {
          errors: [{ field: 'finished_at', code: 'too_small' }],
        });
      }
      await this.repository.finish(id, end);
      this.audit.emitSystem({
        action: ACTION,
        entity_type: 'backup_runs',
        entity_id: id,
        before: { status: run.status },
        // The audit row never carries a key, a password or a bucket name (CG-SEC-10).
        after: {
          kind: run.kind,
          status: body.status,
          location: end.location ?? null,
          size_bytes: end.size_bytes ?? null,
        },
      });
    });
    return this.read(id);
  }

  /** P8.INT.03 */
  get(id: string): Promise<BackupRunView> {
    return this.read(id);
  }

  private async read(id: string): Promise<BackupRunView> {
    const row = await this.repository.find(id);
    if (row === null) throw notFound();
    const [view] = await this.runs.views([row]);
    if (view === undefined) throw new Error('BackupReports.read: no view');
    return view;
  }
}

/** A repeat of the report that finished the run: every member equals the stored one. */
function sameEnd(
  run: BackupRunRow,
  end: {
    status: number;
    finished_at: Date;
    size_bytes: number | undefined;
    location: string | undefined;
    checksum: string | undefined;
    error_message: string | null;
  },
): boolean {
  return (
    run.status === end.status &&
    run.finished_at?.getTime() === end.finished_at.getTime() &&
    run.size_bytes === (end.size_bytes ?? null) &&
    run.location === (end.location ?? null) &&
    run.checksum === (end.checksum ?? null) &&
    run.error_message === end.error_message
  );
}
