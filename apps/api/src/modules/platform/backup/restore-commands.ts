import { Injectable } from '@nestjs/common';
import {
  type BackupRunView,
  BackupRunStatus,
  type BackupCancelBody,
  type RestoreAuthorizeBody,
  ErrorCode,
  businessDateOf,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Audit } from '../audit/audit.service.js';
import { BackupRunsRepository } from '../repositories/backup-runs.repository.js';
import { RestoreLock } from '../repositories/restore-lock.js';
import { SettingsWrites } from '../settings/settings-writes.js';
import { BackupRuns } from './backup-runs.js';
import { restorableState } from './restorable.js';

// P8.BAK.03 / 04 — authorise and cancel a restore (P8-RULE-10 · D-DAT-04 · add-backup-restore design D4).
// One transaction, locks first: `RestoreLock` → the source run `FOR UPDATE` → the 422 checks → the pending
// restore (409) → the maintenance write → the kind 4 run → the audit rows. The application restores nothing:
// the script of the runbook does, after reading the authorisation. The guard has decided `backup.restore` at
// company scope; no Idempotency-Key is used (P8-RULE-19: idempotent by state).

export const RESTORE_RUNBOOK = 'RB-RESTORE';
/** The English maintenance message when the body gives none (spec "The authorisation turns maintenance on"). */
export const DEFAULT_RESTORE_MESSAGE_EN = 'Restoring data — back soon';

export interface RestoreAuthorized {
  readonly restore_run: BackupRunView;
  readonly source_run: BackupRunView;
  readonly runbook: typeof RESTORE_RUNBOOK;
}

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

function actorUserId(): string {
  const userId = RequestContext.current()?.user_id;
  if (userId === undefined) throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
  return userId;
}

@Injectable()
export class RestoreCommands {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: BackupRunsRepository,
    private readonly lock: RestoreLock,
    private readonly writes: SettingsWrites,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly runs: BackupRuns,
  ) {}

  async authorize(sourceId: string, body: RestoreAuthorizeBody): Promise<RestoreAuthorized> {
    const actor = actorUserId();
    const restoreId = uuidV7(this.clock.now().getTime());
    await this.runner.run(async (tx) => {
      await this.lock.acquire(tx);
      const source = await this.repository.lockById(sourceId);
      if (source === null) throw notFound();
      const state = restorableState(source, this.clock.now());
      if (!state.restorable) {
        throw new ProblemException(ErrorCode.BACKUP_NOT_RESTORABLE, 422, {
          context: { reason: state.reason },
        });
      }
      if (body.confirm_backup_date !== businessDateOf(source.started_at)) {
        throw new ProblemException(ErrorCode.CONFIRM_MISMATCH, 422);
      }
      const pending = await this.repository.pendingRestore(tx);
      if (pending !== null) {
        throw new ProblemException(ErrorCode.RESTORE_PENDING, 409, {
          context: { run_id: pending },
        });
      }
      // The same write as the screen's own switch; its action is the one P1.SYS.03 declares (reading 7).
      await this.writes.write(tx, {
        key: 'system.maintenance',
        value: {
          enabled: true,
          until: null,
          message_mm: body.maintenance_message_mm,
          message_en: body.maintenance_message_en ?? DEFAULT_RESTORE_MESSAGE_EN,
        },
        branchId: null,
        action: 'system.maintenance',
        actorUserId: actor,
      });
      await this.repository.insert({
        id: restoreId,
        kind: 4,
        started_at: this.clock.now(),
        location: source.location,
        performed_by_user_id: actor,
        reason: body.reason,
      });
      await this.audit.emit({
        action: 'backup.restore_authorize',
        entity_type: 'backup_runs',
        entity_id: restoreId,
        after: { source_run_id: source.id, source_kind: source.kind, location: source.location },
        reason: body.reason,
      });
    });
    const [restore, source] = await Promise.all([
      this.repository.find(restoreId),
      this.repository.find(sourceId),
    ]);
    if (restore === null || source === null) throw new Error('RestoreCommands: the run vanished');
    const [restoreRun, sourceRun] = await this.runs.views([restore, source]);
    if (restoreRun === undefined || sourceRun === undefined) throw new Error('no views');
    return { restore_run: restoreRun, source_run: sourceRun, runbook: RESTORE_RUNBOOK };
  }

  /** P8.BAK.04: a pending restore becomes FAILED `cancelled: <reason>`; maintenance stays as it is. */
  async cancel(id: string, body: BackupCancelBody): Promise<BackupRunView> {
    await this.runner.run(async (tx) => {
      await this.lock.acquire(tx);
      const run = await this.repository.lockById(id);
      if (run === null) throw notFound();
      if (run.kind !== 4 || run.status !== BackupRunStatus.RUNNING) {
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
          context: { status: run.status },
        });
      }
      await this.repository.finish(id, {
        status: BackupRunStatus.FAILED,
        finished_at: this.clock.now(),
        error_message: `cancelled: ${body.reason}`,
      });
      await this.audit.emit({
        action: 'backup.restore_cancel',
        entity_type: 'backup_runs',
        entity_id: id,
        before: { status: run.status },
        after: { status: BackupRunStatus.FAILED },
        reason: body.reason,
      });
    });
    const run = await this.repository.find(id);
    const [view] = run === null ? [] : await this.runs.views([run]);
    if (view === undefined) throw new Error('RestoreCommands.cancel: the run vanished');
    return view;
  }
}
