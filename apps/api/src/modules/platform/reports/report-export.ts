import { Injectable } from '@nestjs/common';
import {
  EXPORT_PAGE_ROWS,
  ExportKind,
  type ReportColumn,
  type ReportCommonQuery,
  type ReportKey,
  todayMmt,
} from '@point/shared';
import type { z } from 'zod';

import type { Scope } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ReportTables, type TableSpec } from '../repositories/report-tables.repository.js';
import { SettingsReader } from '../settings/settings-reader.js';
import { rangeOfBounds } from '../exports/export-file-name.js';
import type {
  ExportCell,
  ExportColumn,
  ExportLanguage,
  ExportRow,
  ExportSource,
} from '../exports/export-source.js';
import type { ReportContext } from './report-definition.js';
import { type ReportCodeGroup, codeLabel, exportLabel } from './report-export-labels.js';
import { periodOfReport } from './report-period.js';
import { ReportRegistry } from './report-registry.js';
import { ReportScope } from './report-scope.js';

// The export sources of the reports (add-reports-operations design D8 · P8-RULE-08 · P8.EXP.01): a report
// module writes one small adapter `<module>/reports/<key>.export.ts` that names its detail table, and this
// service turns it into an `ExportSource` on the engine of `platform/exports`. The rows are the rows of the
// screen's detail table — the same statement, the same scope, the same period, the same order — read in
// keyset pages of `EXPORT_PAGE_ROWS` instead of 100; nothing is cached. A report error (a range of more than
// 366 days, a date after today, a branch outside the grant) fails the export with the report's own code.

/** The detail table an export serves, and how its rows become cells. */
export interface ReportExportDetail<Q extends ReportCommonQuery> {
  /** `detail` of the screen; an export without one serves this table. */
  readonly detail: string;
  readonly columns: readonly ReportColumn[];
  /** The columns that carry a code: their cell is the word of the code, not the number. */
  readonly codes?: Readonly<Record<string, ReportCodeGroup>>;
  /** The table's statement for the resolved scope, period and filters (no statement is sent here). */
  spec(ctx: ReportContext<Q>): TableSpec;
  /** Completes the rows of a page the way the screen does (receipt numbers …); one query per page. */
  complete?(db: Tx, rows: Record<string, unknown>[]): Promise<Record<string, unknown>[]>;
}

export interface ReportExportInput<Q extends ReportCommonQuery> {
  readonly key: ReportKey;
  /** The module name of the report's code (`report_stock`): the scope of the export is that of the module's grants. */
  readonly module: string;
  /** The report's view code (`report_stock.view`) — the code the caller needs on top of `data.export`. */
  readonly code: string;
  readonly schema: z.ZodType<Q>;
  readonly table: ReportExportDetail<Q>;
}

const TEXT_COLUMNS: ReadonlySet<ReportColumn['type']> = new Set(['string', 'employee', 'branch']);
const NUMBER_COLUMNS: ReadonlySet<ReportColumn['type']> = new Set(['count', 'quantity', 'minutes']);

/** How the file writes a column of the screen's table; a type no detail table of a report uses yet is a bug. */
function writerTypeOf(column: ReportColumn, coded: boolean): ExportColumn['type'] {
  if (coded || TEXT_COLUMNS.has(column.type)) return 'text';
  if (NUMBER_COLUMNS.has(column.type)) return 'number';
  if (column.type === 'money' || column.type === 'date' || column.type === 'datetime') {
    return column.type;
  }
  throw new RangeError(
    `report export: column ${column.key} of type ${column.type} has no cell yet`,
  );
}

interface Named {
  readonly name_mm?: string | null;
  readonly name_en?: string | null;
}

/** `{ id, name_mm, name_en }` as one text in the language, the other language when it has none. */
function nameOf(value: Named, language: ExportLanguage): string | null {
  const [first, second] =
    language === 1 ? [value.name_mm, value.name_en] : [value.name_en, value.name_mm];
  return first ?? second ?? null;
}

function cellOf(
  column: ReportColumn,
  value: unknown,
  language: ExportLanguage,
  group: ReportCodeGroup | undefined,
): ExportCell {
  if (value === null || value === undefined) return null;
  if (group !== undefined) {
    if (typeof value !== 'number')
      throw new TypeError(`report export: ${column.key} is not a code`);
    return codeLabel(language, group, value);
  }
  switch (writerTypeOf(column, false)) {
    case 'text':
      if (typeof value === 'object') return nameOf(value as Named, language);
      return String(value);
    case 'number':
    case 'money':
      if (typeof value === 'number' || typeof value === 'bigint') return value;
      throw new TypeError(`report export: ${column.key} is not a number`);
    default:
      return String(value);
  }
}

@Injectable()
export class ReportExports {
  constructor(
    private readonly registry: ReportRegistry,
    private readonly scopes: ReportScope,
    private readonly settings: SettingsReader,
    private readonly clock: Clock,
  ) {}

  /** The source of one report's detail table, ready for `ExportSources.register`. */
  source<Q extends ReportCommonQuery>(input: ReportExportInput<Q>): ExportSource<Q> {
    const { table } = input;
    return {
      kind: ExportKind.REPORT,
      key: input.key,
      module: input.module,
      code: input.code,
      parseQuery: (raw) => input.schema.parse(raw),
      rangeOf: (query) => rangeOfBounds(query.from, query.to),
      count: async (tx, query, scope) => {
        const spec = table.spec(await this.context(input, tx, query, scope));
        // A sort the table does not allow is 400 here, before the 202 of a large export is answered.
        ReportTables.sortOf(spec, query.sort);
        return ReportTables.count(tx, spec);
      },
      pages: (tx, query, scope, language) => this.pages(input, tx, query, scope, language),
      columns: (language) =>
        table.columns.map((column) => ({
          key: column.key,
          header: exportLabel(language, column.label_key),
          type: writerTypeOf(column, table.codes?.[column.key] !== undefined),
        })),
      // The filters in words belong to the PDF writer, which does not exist yet (add-data-export part C).
      summary: () => [],
    };
  }

  private async *pages<Q extends ReportCommonQuery>(
    input: ReportExportInput<Q>,
    tx: Tx,
    query: Q,
    scope: Scope,
    language: ExportLanguage,
  ): AsyncGenerator<ExportRow[]> {
    const { table } = input;
    const spec = table.spec(await this.context(input, tx, query, scope));
    let cursor: string | undefined;
    do {
      const page = await ReportTables.rows(
        tx,
        spec,
        { sort: query.sort, cursor, limit: EXPORT_PAGE_ROWS },
        EXPORT_PAGE_ROWS,
      );
      const rows = table.complete === undefined ? page.rows : await table.complete(tx, page.rows);
      yield rows.map((row) =>
        Object.fromEntries(
          table.columns.map((column) => [
            column.key,
            cellOf(column, row[column.key], language, table.codes?.[column.key]),
          ]),
        ),
      );
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
  }

  /** The scope, period and filters the screen would run with, for the scope of the module's grants. */
  private async context<Q extends ReportCommonQuery>(
    input: ReportExportInput<Q>,
    db: Tx,
    query: Q,
    scope: Scope,
  ): Promise<ReportContext<Q>> {
    const report = this.registry.get(input.key);
    if (report === undefined) throw new Error(`report export: ${input.key} is not registered`);
    const resolved = await this.scopes.within(scope, query.branch_id);
    const today = todayMmt(this.clock.now());
    const { period, months } = await periodOfReport(report.meta, query, this.settings, today);
    return { db, query, period, months, scope: resolved, today };
  }
}
