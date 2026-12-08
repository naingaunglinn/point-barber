import { EXPORT_PAGE_ROWS, type ExportCreate, ExportFormat } from '@point/shared';

import type { Scope } from '../../../common/access/grant-set.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import type { ExportRow as StoredExport } from '../repositories/exports.repository.js';
import { TabularWriter } from '../files/tabular-writer.js';
import type { ExportColumn, ExportLanguage, ExportRow, ExportSource } from './export-source.js';

// What the request path and the job share: the media type of each format, the rows of a source read in
// pages inside one snapshot, and the file built from them (add-data-export design D3 · D7).

export const EXPORT_MEDIA_TYPES: Readonly<Record<ExportFormat, string>> = {
  [ExportFormat.CSV]: 'text/csv; charset=utf-8',
  [ExportFormat.XLSX]: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  [ExportFormat.PDF]: 'application/pdf',
};

/** All rows of the source in the screen's order, one query per page of `EXPORT_PAGE_ROWS` (CG-PERF-02). */
export async function readRows(
  source: ExportSource,
  tx: Tx,
  query: unknown,
  scope: Scope,
  language: ExportLanguage,
): Promise<ExportRow[]> {
  const rows: ExportRow[] = [];
  for await (const page of source.pages(tx, query, scope, language)) {
    if (page.length > EXPORT_PAGE_ROWS) {
      throw new RangeError(
        `export source ${source.key}: a page holds more than ${EXPORT_PAGE_ROWS} rows`,
      );
    }
    rows.push(...page);
  }
  return rows;
}

/** The CSV file; the XLSX and PDF writers come with their own tasks (2.6, part C). */
export function buildTable(
  format: ExportFormat,
  columns: readonly ExportColumn[],
  rows: readonly ExportRow[],
): Buffer {
  if (format === ExportFormat.CSV) return TabularWriter.toCsv(columns, rows);
  throw new Error(`export format ${format} has no writer yet`);
}

/** What the policy needs, rebuilt from a stored `exports` row (the job and the download link check it again). */
export function exportRequestOf(row: StoredExport): ExportCreate {
  return {
    kind: row.kind,
    format: row.format,
    query: { ...row.query },
    language: row.language,
    ...(row.key === null ? {} : { key: row.key }),
    ...(row.branch_id === null ? {} : { branch_id: row.branch_id }),
    ...(row.size === null ? {} : { size: row.size }),
  };
}
