import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  AttachmentKind,
  EXPORT_EXTENSIONS,
  EXPORT_MAX_ROWS,
  type ExportCreate,
  ErrorCode,
  EmployeeStatus,
  ExportFormat,
  ExportKind,
  UserStatus,
  todayMmt,
  userRoom,
} from '@point/shared';

import { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Attachments } from '../attachments/attachments.service.js';
import { type JobAttempt, Jobs } from '../jobs/jobs.service.js';
import { type ExportRow, ExportsRepository } from '../repositories/exports.repository.js';
import { RegisteredGrantSource } from '../settings/ports.js';
import { StorageService } from '../storage/storage.service.js';
import { EXPORT_MEDIA_TYPES, buildTable, readRows } from './export-files.js';
import { exportFileName } from './export-file-name.js';
import { ExportPolicy } from './export-policy.js';
import { type ExportSourceKind, ExportSources } from './export-source.js';
import { EXPORT_RUN } from './exports.service.js';

// The job `export.run` (ADR-002 · add-data-export design D4 / D5 / D9): one file for one `exports` row. The
// job data is the export id and nothing else. Steps: (0) the requester's rights again (owner EX1 = B);
// (1) a file stored by an earlier attempt is only announced again; (2) its own snapshot counts and reads;
// (3) the object is put outside any transaction; (4) one short transaction stores the `attachments` row and
// collects `export.ready`. A failed insert deletes the object and fails the attempt. The last attempt (and a
// lost right at once) tells the requester with an error code and no text.

export interface ExportRunData {
  readonly export_id: string;
}

/** The message is exactly an error code and nothing else (design D9): no free text reaches the API. */
export class ExportFailed extends Error {
  constructor(
    readonly code: string,
    /** The numeric context of the code (`row_count`, `max_rows`, `max_days`); numbers only. */
    readonly params?: Readonly<Record<string, number>>,
    /** A right that is gone: no retry makes it come back, so the requester is told at the first attempt. */
    readonly final = false,
  ) {
    super(code);
    this.name = 'ExportFailed';
  }
}

/** The body the policy checked when the export was requested, rebuilt from the stored row. */
function bodyOf(row: ExportRow): ExportCreate {
  return {
    kind: row.kind,
    format: row.format,
    ...(row.key === null ? {} : { key: row.key }),
    query: { ...row.query },
    ...(row.branch_id === null ? {} : { branch_id: row.branch_id }),
    ...(row.size === null ? {} : { size: row.size }),
    language: row.language,
  };
}

@Injectable()
export class ExportRunJob implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly runner: TransactionRunner,
    private readonly repository: ExportsRepository,
    private readonly policy: ExportPolicy,
    private readonly sources: ExportSources,
    private readonly grantSource: RegisteredGrantSource,
    private readonly attachments: Attachments,
    private readonly storage: StorageService,
    private readonly events: DomainEvents,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    // One export at a time in a process: the whole file is built in memory (design D3).
    this.jobs.register<ExportRunData>(EXPORT_RUN, (data, attempt) => this.handle(data, attempt), {
      localConcurrency: 1,
    });
  }

  async handle(data: ExportRunData, attempt: JobAttempt): Promise<object> {
    const row = await this.runner.run((tx) => this.repository.findById(tx, data.export_id));
    if (row === null) throw new Error(`export.run: no exports row ${data.export_id}`);
    try {
      return await this.make(row);
    } catch (error) {
      const failed = this.asFailed(error);
      const last = attempt.retry_count >= attempt.retry_limit;
      const tell = failed?.final === true ? attempt.retry_count === 0 : last;
      if (tell) await this.tellFailed(row, failed ?? new ExportFailed(ErrorCode.INTERNAL_ERROR));
      throw failed ?? error;
    }
  }

  private async make(row: ExportRow): Promise<object> {
    const stored = await this.attachments.findGenerated('exports', row.id);
    if (stored.length > 0) {
      // The first attempt died after its commit: announce again (the client refetches, so it is harmless).
      await this.runner.run(() => {
        this.collectReady(row, 'completed', this.nameOf(row));
        return Promise.resolve();
      });
      return { row_count: row.row_count ?? 0, truncated: false };
    }
    const requester = await this.requesterRights(row);
    const access = this.policy.check(bodyOf(row), requester.grants);
    if (access.kind === 'poster' || row.format === ExportFormat.PDF) {
      throw new Error('export.run: the PDF and poster branch comes with part C of add-data-export');
    }
    const query = access.source.parseQuery(row.query);
    const language = row.language;
    const { rows } = await this.runner
      .snapshot(async (tx) => {
        const total = await access.source.count(tx, query, access.scope);
        if (total > EXPORT_MAX_ROWS) {
          throw new ExportFailed(ErrorCode.EXPORT_TOO_LARGE, {
            row_count: total,
            max_rows: EXPORT_MAX_ROWS,
          });
        }
        return { rows: await readRows(access.source, tx, query, access.scope, language) };
      })
      .catch((error: unknown) => {
        // A business error of the source (`report_timeout`, `range_too_long`) is the failure's code.
        if (error instanceof ProblemException) throw new ExportFailed(error.code);
        throw error;
      });
    const body = buildTable(row.format, access.source.columns(language), rows);
    const file_name = exportFileName({
      kind: row.kind,
      key: row.key,
      range: access.source.rangeOf(query),
      businessDate: row.business_date,
      format: row.format,
    });
    const key = this.attachments.newGeneratedKey(EXPORT_EXTENSIONS[row.format], 'exports');
    // The put is outside any transaction (CG-DB-10).
    await this.storage.put(key.storage_key, body, EXPORT_MEDIA_TYPES[row.format]);
    try {
      await this.runner.run(async (tx) => {
        await this.attachments.storeGenerated(tx, {
          id: key.id,
          company_id: requester.company_id,
          entity_type: 'exports',
          entity_id: row.id,
          kind: AttachmentKind.DOCUMENT,
          file_name,
          mime_type: EXPORT_MEDIA_TYPES[row.format],
          size_bytes: body.length,
          storage_key: key.storage_key,
          uploaded_by_user_id: row.requested_by_user_id,
        });
        this.collectReady(row, 'completed', file_name);
      });
    } catch (error) {
      // No object without a row is left by this handler.
      await this.storage.delete(key.storage_key);
      throw error;
    }
    return { row_count: rows.length, truncated: false };
  }

  /** Step (0): the requester is an active user and employee and still holds the code (EX1 = B). */
  private async requesterRights(row: ExportRow): Promise<{ grants: GrantSet; company_id: string }> {
    const requester = await this.runner.run((tx) =>
      this.repository.requesterOf(tx, row.requested_by_user_id),
    );
    if (
      requester === null ||
      requester.user_status !== UserStatus.ACTIVE ||
      requester.employee_status !== EmployeeStatus.ACTIVE
    ) {
      throw new ExportFailed(ErrorCode.FORBIDDEN, undefined, true);
    }
    const grants = GrantSet.build(
      await this.grantSource.rowsFor(requester.employee_id),
      todayMmt(this.clock.now()),
    );
    return { grants, company_id: requester.company_id };
  }

  /** A business error or an `ExportFailed` is the failure; a lost right is final. Anything else is null. */
  private asFailed(error: unknown): ExportFailed | null {
    if (error instanceof ExportFailed) return error;
    if (error instanceof ProblemException) {
      // The policy refused at run time: a right that was taken away, a key that is gone, a branch left.
      return new ExportFailed(error.code, undefined, true);
    }
    return null;
  }

  private async tellFailed(row: ExportRow, failed: ExportFailed): Promise<void> {
    await this.runner.run(async (tx) => {
      if (failed.params !== undefined) {
        await this.repository.setErrorParams(tx, row.id, failed.params);
      }
      this.collectReady(row, 'failed', this.nameOf(row), failed.code);
    });
  }

  /** The name the file has or would have had (a failed export carries it too). */
  private nameOf(row: ExportRow): string {
    const source = row.key === null ? undefined : this.sources.find(listOrReport(row), row.key);
    let range = null;
    try {
      range = source === undefined ? null : source.rangeOf(source.parseQuery(row.query));
    } catch {
      range = null;
    }
    return exportFileName({
      kind: row.kind,
      key: row.key,
      range,
      businessDate: row.business_date,
      format: row.format,
    });
  }

  private collectReady(
    row: ExportRow,
    status: 'completed' | 'failed',
    fileName: string,
    errorCode?: string,
  ): void {
    this.events.collect({
      name: 'export.ready',
      payload: {
        export_id: row.id,
        status,
        file_name: fileName,
        ...(errorCode === undefined ? {} : { error_code: errorCode }),
      },
      rooms: [userRoom(row.requested_by_user_id)],
    });
  }
}

const listOrReport = (row: ExportRow): ExportSourceKind =>
  row.kind === ExportKind.REPORT ? ExportKind.REPORT : ExportKind.LIST;
