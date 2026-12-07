import { Injectable } from '@nestjs/common';
import {
  EXPORT_MAX_ROWS,
  EXPORT_SYNC_MAX_ROWS,
  type ExportCreate,
  type ExportDto,
  ErrorCode,
  ExportFormat,
  FieldIssueCode,
  UiLanguage,
  businessDateOf,
  isPosterKind,
  toMmtIso,
} from '@point/shared';
import { ZodError } from 'zod';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { toFieldErrors } from '../../../common/http/zod-issues.js';
import { Audit } from '../audit/audit.service.js';
import { Jobs } from '../jobs/jobs.service.js';
import { ExportsRepository } from '../repositories/exports.repository.js';
import { SettingsReader } from '../settings/settings-reader.js';
import { type ExportAccess, ExportPolicy } from './export-policy.js';
import { EXPORT_MEDIA_TYPES, buildTable, readRows } from './export-files.js';
import { exportFileName } from './export-file-name.js';
import { maskedQuery } from './export-query.js';
import type { ExportLanguage, ExportRow, ExportSource } from './export-source.js';

// `POST /v1/exports` (P8.EXP.01 · add-data-export design D2 / D3 / D5): the policy first, then one
// `REPEATABLE READ READ ONLY` snapshot that counts (422 above 50,000) and, for a CSV or XLSX of 5,000 rows or
// fewer, reads the rows. 200 = the file, nothing stored; 202 = the `exports` row, the audit row and the job
// `export.run` in one transaction. Every accepted export writes the audit row `export.run` with its
// transaction (P8-RULE-20); a refused one writes none. The handler of `export.run` comes with part B.

export const EXPORT_RUN = 'export.run';
export const EXPORT_AUDIT_ACTION = 'export.run';
/** Synchronous builds of up to 5,000 rows at once in a process (design D3, an implementer bound). */
const MAX_SYNC_BUILDS = 2;

export interface ExportFile {
  readonly file_name: string;
  readonly media_type: string;
  readonly body: Buffer;
}

export type ExportOutcome =
  | { readonly status: 200; readonly file: ExportFile }
  | { readonly status: 202; readonly export: ExportDto };

export interface ExportCaller {
  readonly user_id: string;
  readonly grants: GrantSet;
}

/** At most `limit` holders at once; the others wait their turn. */
class Gate {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly limit: number) {}

  async run<T>(work: () => T | Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active += 1;
    try {
      return await work();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }
}

/** A filter the source's own schema refuses is 400 `validation` naming the member under `query`. */
const invalidQuery = (error: unknown): ProblemException =>
  new ProblemException(ErrorCode.VALIDATION, 400, {
    errors:
      error instanceof ZodError
        ? toFieldErrors(error.issues).map((issue) => ({ ...issue, field: `query.${issue.field}` }))
        : [{ field: 'query', code: FieldIssueCode.INVALID_VALUE }],
  });

/** The one branch an export was filtered to (P8-RULE-20); null for none or several. */
function branchOfQuery(query: Readonly<Record<string, unknown>>): string | null {
  const branch = query['branch_id'];
  return typeof branch === 'string' ? branch : null;
}

/**
 * The body with only the members of its kind (DB Part 8 v1.3, app rules: key NULL ⇔ poster, branch_id and size
 * set ⇔ poster): a stray `branch_id` or `size` of a list or report, or a `key` of a poster, is not stored or
 * audited. The filter of a list stays in `query`.
 */
function membersOfKind(body: ExportCreate): ExportCreate {
  const { key, branch_id, size, ...rest } = body;
  if (isPosterKind(body.kind)) {
    return {
      ...rest,
      ...(branch_id === undefined ? {} : { branch_id }),
      ...(size === undefined ? {} : { size }),
    };
  }
  return { ...rest, ...(key === undefined ? {} : { key }) };
}

@Injectable()
export class ExportsService {
  private readonly builds = new Gate(MAX_SYNC_BUILDS);

  constructor(
    private readonly policy: ExportPolicy,
    private readonly runner: TransactionRunner,
    private readonly repository: ExportsRepository,
    private readonly audit: Audit,
    private readonly jobs: Jobs,
    private readonly settings: SettingsReader,
    private readonly clock: Clock,
  ) {}

  async create(request: ExportCreate, caller: ExportCaller): Promise<ExportOutcome> {
    // The policy is the first statement (API-PERM-02): nothing is counted or read before it answers.
    const access = this.policy.check(request, caller.grants);
    const body = membersOfKind(request);
    const query = body.query ?? {};
    const requestedAt = this.clock.now();
    const businessDate = businessDateOf(requestedAt);
    if (access.kind === 'poster') {
      const language = await this.languageOf(body, caller.user_id);
      return this.accept(body, caller, { requestedAt, businessDate, language, rowCount: null });
    }

    const parsed = this.parse(access.source, body);
    const language = await this.languageOf(body, caller.user_id);
    const sync = body.format !== ExportFormat.PDF;
    // One snapshot: the count, and the rows when the file is answered at once.
    const { count, rows } = await this.runner.snapshot(async (tx) => {
      const total = await access.source.count(tx, parsed, access.scope);
      if (total > EXPORT_MAX_ROWS) {
        throw new ProblemException(ErrorCode.EXPORT_TOO_LARGE, 422, {
          context: { row_count: total, max_rows: EXPORT_MAX_ROWS },
        });
      }
      const read =
        sync && total <= EXPORT_SYNC_MAX_ROWS
          ? await readRows(access.source, tx, parsed, access.scope, language)
          : null;
      return { count: total, rows: read };
    });

    if (rows === null) {
      return this.accept(body, caller, { requestedAt, businessDate, language, rowCount: count });
    }
    // 200: the audit row commits before the body is sent; the file is built after it.
    await this.runner.run(() => this.emitAudit(body, query, count, null));
    const file = await this.builds.run(() =>
      this.fileOf(body, access, parsed, rows, language, businessDate),
    );
    return { status: 200, file };
  }

  /** The 202 path: the row, the audit row and the job in one READ COMMITTED transaction (design D5). */
  private async accept(
    body: ExportCreate,
    caller: ExportCaller,
    facts: {
      requestedAt: Date;
      businessDate: string;
      language: ExportLanguage;
      rowCount: number | null;
    },
  ): Promise<ExportOutcome> {
    const id = uuidV7(facts.requestedAt.getTime());
    const query = body.query ?? {};
    const row = await this.runner.run(async (tx) => {
      const stored = await this.repository.insert(
        tx,
        {
          id,
          requested_by_user_id: caller.user_id,
          kind: body.kind,
          key: body.key ?? null,
          format: body.format,
          query,
          branch_id: body.branch_id ?? null,
          size: body.size ?? null,
          language: facts.language,
          row_count: facts.rowCount,
          requested_at: facts.requestedAt,
          business_date: facts.businessDate,
        },
        facts.requestedAt,
      );
      await this.emitAudit(body, query, facts.rowCount, id);
      // The job data is the export id and nothing else (owner EX9 = B); the job id is the export id.
      await this.jobs.send(tx, EXPORT_RUN, { export_id: id }, { id });
      return stored;
    });
    return {
      status: 202,
      export: {
        id: row.id,
        kind: row.kind,
        key: row.key,
        format: row.format,
        status: 'queued',
        row_count: row.row_count,
        truncated: false,
        file_name: null,
        size_bytes: null,
        error_code: null,
        created_at: toMmtIso(row.created_at),
        completed_at: null,
        expires_at: null,
      },
    };
  }

  private async emitAudit(
    body: ExportCreate,
    query: Readonly<Record<string, unknown>>,
    rowCount: number | null,
    entityId: string | null,
  ): Promise<void> {
    const poster = isPosterKind(body.kind);
    await this.audit.emit({
      action: EXPORT_AUDIT_ACTION,
      entity_type: 'exports',
      entity_id: entityId,
      // A poster = its branch; a list or report = the one branch it was filtered to, else none (P8-RULE-20).
      branch_id: poster ? (body.branch_id ?? null) : branchOfQuery(query),
      after: {
        kind: body.kind,
        key: body.key ?? null,
        format: body.format,
        query: maskedQuery(query),
        // A poster has no row count; a PDF holds the full count, not the rows shown.
        ...(rowCount === null ? {} : { row_count: rowCount }),
      },
    });
  }

  private parse(source: ExportSource, body: ExportCreate): unknown {
    try {
      return source.parseQuery(body.query ?? {});
    } catch (error) {
      throw invalidQuery(error);
    }
  }

  private fileOf(
    body: ExportCreate,
    access: Extract<ExportAccess, { kind: 'source' }>,
    parsed: unknown,
    rows: readonly ExportRow[],
    language: ExportLanguage,
    businessDate: string,
  ): ExportFile {
    return {
      file_name: exportFileName({
        kind: body.kind,
        key: body.key,
        range: access.source.rangeOf(parsed),
        businessDate,
        format: body.format,
      }),
      media_type: EXPORT_MEDIA_TYPES[body.format],
      body: buildTable(body.format, access.source.columns(language), rows),
    };
  }

  /** `language` of the body, else the caller's `ui_language`, else `system.default_language` (P8-RULE-08). */
  private async languageOf(body: ExportCreate, userId: string): Promise<ExportLanguage> {
    if (body.language !== undefined) return body.language;
    const own = await this.runner.snapshot((tx) => this.repository.requesterOf(tx, userId));
    if (own?.ui_language === UiLanguage.MY || own?.ui_language === UiLanguage.EN) {
      return own.ui_language;
    }
    const { 'system.default_language': fallback } = await this.settings.effective([
      'system.default_language',
    ]);
    return fallback === UiLanguage.EN ? UiLanguage.EN : UiLanguage.MY;
  }
}
