import { Injectable } from '@nestjs/common';
import {
  AttachmentKind,
  EXPORT_MAX_ROWS,
  ErrorCode,
  ExportFormat,
  type ExportKind,
  UserStatus,
  EmployeeStatus,
  todayMmt,
  userRoom,
} from '@point/shared';

import { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Attachments } from '../attachments/attachments.service.js';
import { type ExportRow, ExportsRepository } from '../repositories/exports.repository.js';
import { RegisteredGrantSource } from '../settings/ports.js';
import { StorageService } from '../storage/storage.service.js';
import { type ExportRange, exportFileName } from './export-file-name.js';
import { EXPORT_MEDIA_TYPES, buildTable, exportRequestOf, readRows } from './export-files.js';
import { ExportPolicy } from './export-policy.js';
import { ExportSources } from './export-source.js';

// The handler of the queue `export.run` (add-data-export design D4 · D5 · D9 · CG-DB-10): one job writes one
// file and tells the requester. It checks the rights held now first (EX1 = B), closes its snapshot before it
// builds, never calls the bucket inside a transaction, and on a retry only sends the event again. A failure
// of the last attempt tells the requester an error code and nothing else (no message, no `job.failed`).

export const EXPORT_RUN = 'export.run';
export const EXPORT_READY = 'export.ready';

/** The job data: the export id only (EX9 = B). */
export interface ExportRunData {
  readonly export_id: string;
}

/** The job `output`; `error_code` marks a failure that needed no retry. */
export type ExportRunOutput =
  { readonly row_count: number; readonly truncated: boolean } | { readonly error_code: string };

/** A business error: its message is the error code and nothing else (design D9). */
export class ExportFailed extends Error {
  constructor(
    readonly code: string,
    readonly params: Readonly<Record<string, number>> = {},
    readonly final = false,
  ) {
    super(code);
    this.name = 'ExportFailed';
  }
}

/** A right lost since the request: final (EX1 = B). */
const denied = (): ExportFailed => new ExportFailed(ErrorCode.FORBIDDEN, {}, true);

const KNOWN_CODES: ReadonlySet<string> = new Set(Object.values(ErrorCode));

/** The numbers of a problem's `context`; any other member is dropped. */
function numbersOf(context: Readonly<Record<string, unknown>> | undefined): Record<string, number> {
  const entries = Object.entries(context ?? {}).filter(
    (entry): entry is [string, number] => typeof entry[1] === 'number',
  );
  return Object.fromEntries(entries);
}

/** The business error of an exception, or null when it is any other failure (reported as `internal_error`). */
function businessError(error: unknown): ExportFailed | null {
  if (error instanceof ExportFailed) return error;
  if (error instanceof ProblemException && KNOWN_CODES.has(error.code)) {
    return new ExportFailed(error.code, numbersOf(error.options.context));
  }
  return null;
}

@Injectable()
export class ExportRunJob {
  constructor(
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

  async handle(
    data: ExportRunData,
    attempt: { readonly retry_count: number; readonly retry_limit: number },
  ): Promise<ExportRunOutput | undefined> {
    const row = await this.runner.snapshot((tx) => this.repository.findById(tx, data.export_id));
    // Gone only when `exports.purge` took it.
    if (row === null) return undefined;
    try {
      return await this.make(row);
    } catch (error) {
      const failure = businessError(error);
      const last = attempt.retry_count >= attempt.retry_limit;
      if (failure?.final !== true && !last) throw failure ?? error;
      await this.tellFailed(row, failure ?? new ExportFailed(ErrorCode.INTERNAL_ERROR));
      if (failure?.final === true) return { error_code: failure.code };
      throw failure ?? error;
    }
  }

  private async make(row: ExportRow): Promise<ExportRunOutput> {
    const requester = await this.runner.snapshot((tx) =>
      this.repository.requesterOf(tx, row.requested_by_user_id),
    );
    if (
      requester === null ||
      requester.user_status !== UserStatus.ACTIVE ||
      requester.employee_status !== EmployeeStatus.ACTIVE
    ) {
      throw denied();
    }
    const grants = GrantSet.build(
      await this.grantSource.rowsFor(requester.employee_id),
      todayMmt(this.clock.now()),
    );
    const access = this.policyAnswer(row, grants);

    // A retry after the file was stored: the first attempt may have died before the event.
    const [stored] = (await this.attachments.findGenerated('exports', row.id)).filter(
      (file) => file.kind === AttachmentKind.DOCUMENT,
    );
    if (stored !== undefined) {
      await this.runner.run(() => {
        this.collect(row, 'completed', stored.file_name);
        return Promise.resolve();
      });
      return { row_count: row.row_count ?? 0, truncated: false };
    }
    if (access.kind !== 'source' || row.format === ExportFormat.PDF) {
      throw new Error('export.run: the PDF and poster files come with part C of add-data-export');
    }

    const { source, scope } = access;
    const query = source.parseQuery(row.query);
    const { total, rows } = await this.runner.snapshot(async (tx) => {
      const count = await source.count(tx, query, scope);
      if (count > EXPORT_MAX_ROWS) {
        throw new ExportFailed(ErrorCode.EXPORT_TOO_LARGE, {
          row_count: count,
          max_rows: EXPORT_MAX_ROWS,
        });
      }
      return { total: count, rows: await readRows(source, tx, query, scope, row.language) };
    });
    const body = buildTable(row.format, source.columns(row.language), rows);
    const fileName = this.fileNameOf(row, source.rangeOf(query));
    const { id, storage_key } = this.attachments.newGeneratedKey(
      fileName.slice(fileName.lastIndexOf('.') + 1),
      'exports',
    );
    const mime = EXPORT_MEDIA_TYPES[row.format].split(';')[0] ?? '';
    await this.storage.put(storage_key, body, mime);
    try {
      await this.runner.run(async (tx) => {
        await this.attachments.storeGenerated(tx, {
          id,
          company_id: requester.company_id,
          entity_type: 'exports',
          entity_id: row.id,
          kind: AttachmentKind.DOCUMENT,
          file_name: fileName,
          mime_type: mime,
          size_bytes: body.length,
          storage_key,
          uploaded_by_user_id: row.requested_by_user_id,
        });
        this.collect(row, 'completed', fileName);
      });
    } catch (error) {
      // No object without a row is left by this handler.
      await this.storage.delete(storage_key).catch(() => undefined);
      throw error;
    }
    return { row_count: total, truncated: false };
  }

  /** The policy again with the rights held now; a lost right or a branch that left the grant is `forbidden`. */
  private policyAnswer(row: ExportRow, grants: GrantSet): ReturnType<ExportPolicy['check']> {
    try {
      return this.policy.check(exportRequestOf(row), grants);
    } catch (error) {
      if (
        error instanceof ProblemException &&
        (error.code === ErrorCode.FORBIDDEN || error.code === ErrorCode.OUT_OF_SCOPE)
      ) {
        throw denied();
      }
      throw error;
    }
  }

  /** The numbers of the code go into the row, the event after the commit. */
  private async tellFailed(row: ExportRow, failure: ExportFailed): Promise<void> {
    await this.runner.run(async (tx) => {
      if (Object.keys(failure.params).length > 0) {
        await this.repository.setErrorParams(tx, row.id, failure.params);
      }
      this.collect(row, 'failed', this.fileNameOf(row, this.rangeOfRow(row)), failure.code);
    });
  }

  /** The range the file name shows, or null when the source is gone or its filter no longer parses. */
  private rangeOfRow(row: ExportRow): ExportRange | null {
    if (row.key === null) return null;
    const source = this.sources.find(row.kind as 1 | 2, row.key);
    if (source === undefined) return null;
    try {
      return source.rangeOf(source.parseQuery(row.query));
    } catch {
      return null;
    }
  }

  private fileNameOf(row: ExportRow, range: ExportRange | null): string {
    return exportFileName({
      kind: row.kind as ExportKind,
      key: row.key,
      range,
      businessDate: row.business_date,
      format: row.format,
    });
  }

  /** `export.ready` to the requester's room only (API-RT-02). */
  private collect(
    row: ExportRow,
    status: 'completed' | 'failed',
    fileName: string,
    errorCode?: string,
  ): void {
    this.events.collect({
      name: EXPORT_READY,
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
