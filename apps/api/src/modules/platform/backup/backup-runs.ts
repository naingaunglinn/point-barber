import { Injectable } from '@nestjs/common';
import {
  type BackupListPage,
  type BackupListQuery,
  type BackupListSummary,
  type BackupRunView,
  ErrorCode,
  mmtDate,
  nextBusinessDate,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { UploaderNames } from '../attachments/uploader-names.js';
import {
  type BackupRunRow,
  BackupRunsRepository,
  type BackupSummaryRow,
} from '../repositories/backup-runs.repository.js';
import { restorableState } from './restorable.js';

// P8.BAK.01 / 02 — the reads of the backup runs (add-backup-restore design D1 / D2). Every read of the
// endpoints needs `backup.view` or `backup.restore` held at company scope: backup runs are system-wide state
// (the stated exception of API-PERM-03 / 07). The guard (`@CanView('backup')`) has let a holder of any
// `backup.*` code in; the first line of each handler answers `company_scope_required` to a branch holder.

const iso = (value: Date | null): string | null => (value === null ? null : toMmtIso(value));

function summaryOf(row: BackupSummaryRow): BackupListSummary {
  return {
    last_daily_success_at: iso(row.last_daily_success_at),
    last_weekly_success_at: iso(row.last_weekly_success_at),
    last_restore_test:
      row.last_restore_test_at === null || row.last_restore_test_status === null
        ? null
        : { at: toMmtIso(row.last_restore_test_at), status: row.last_restore_test_status },
    pending_restore_id: row.pending_restore_id,
  };
}

@Injectable()
export class BackupRuns {
  constructor(
    private readonly repository: BackupRunsRepository,
    private readonly names: UploaderNames,
    private readonly clock: Clock,
  ) {}

  /** 403 `company_scope_required` unless the caller holds `backup.view` or `backup.restore` at company scope. */
  requireCompanyRead(): void {
    const grants = RequestContext.current()?.grants;
    if (grants === undefined) throw new Error('BackupRuns: the access guard set no grants');
    if (!grants.isCompany('backup.view') && !grants.isCompany('backup.restore')) {
      throw new ProblemException(ErrorCode.COMPANY_SCOPE_REQUIRED, 403);
    }
  }

  async list(query: BackupListQuery): Promise<BackupListPage> {
    this.requireCompanyRead();
    const rows = await this.repository.list({
      kinds: query.kind ?? [],
      statuses: query.status ?? [],
      // Both ends of the Myanmar date range are inclusive: [start of `from`, start of the day after `to`).
      ...(query.from === undefined ? {} : { from: new Date(mmtDate(query.from).getTime()) }),
      ...(query.to === undefined
        ? {}
        : { to: new Date(mmtDate(nextBusinessDate(query.to)).getTime()) }),
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const summary = summaryOf(await this.repository.summary());
    return {
      items: await this.views(page),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
      summary,
    };
  }

  async get(id: string): Promise<BackupRunView> {
    this.requireCompanyRead();
    const row = await this.repository.find(id);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const [view] = await this.views([row]);
    if (view === undefined) throw new Error('BackupRuns.get: no view');
    return view;
  }

  /** The summary behind the list and the one definition of "last success" for the dashboards (#65). */
  async summary(db?: Tx): Promise<BackupListSummary> {
    return summaryOf(await this.repository.summary(db));
  }

  /** Failed runs of kind 1 – 3 since the newest good daily, for the backups card (P8-RULE-16). */
  failedSinceLastDaily(db?: Tx): Promise<number> {
    return this.repository.failedSinceLastDaily(db);
  }

  /** The wire view of runs: Myanmar times, the performer's name, the restorable flag. */
  async views(rows: readonly BackupRunRow[]): Promise<BackupRunView[]> {
    const now = this.clock.now();
    const performers = await this.names.of(
      rows.flatMap((row) => (row.performed_by_user_id === null ? [] : [row.performed_by_user_id])),
    );
    return rows.map((row) => {
      const state = restorableState(row, now);
      return {
        id: row.id,
        kind: row.kind,
        status: row.status,
        started_at: toMmtIso(row.started_at),
        finished_at: iso(row.finished_at),
        size_bytes: row.size_bytes,
        location: row.location,
        checksum: row.checksum,
        error_message: row.error_message,
        performed_by:
          row.performed_by_user_id === null
            ? null
            : {
                user_id: row.performed_by_user_id,
                display_name: performers.get(row.performed_by_user_id) ?? '',
              },
        reason: row.reason,
        notified_at: iso(row.notified_at),
        restorable: state.restorable,
        restorable_reason: state.reason,
      };
    });
  }
}
