import { guardFormula, toMmtIso } from '@point/shared';

// The one writer of tabular files (add-data-export design D7 · ADR-015 decision 5 · CG-SEC-04), shared by the
// exports and by `add-data-import` for its template and error-rows file. `toCsv` is here; `toXlsx` comes
// with the part that adds exceljs.

/** How a cell is written: money and numbers as numbers, dates as dates, a list as one pre-joined text (D7). */
export type TabularColumnType = 'text' | 'money' | 'date' | 'time' | 'datetime' | 'number' | 'list';

export interface TabularColumn {
  /** The member of each row this column reads. */
  readonly key: string;
  /** The label in the language of the file. */
  readonly header: string;
  readonly type: TabularColumnType;
}

/**
 * One cell. `money` and `number` are whole numbers (MMK as `number` or `bigint`); `date` is a business date
 * `YYYY-MM-DD`; `time` is the local `HH:mm`; `datetime` is an ISO 8601 instant; `text` and `list` are text
 * (a list is joined the way the screen joins it). `null` is an empty cell.
 */
export type TabularCell = string | number | bigint | boolean | null;

export type TabularRow = Readonly<Record<string, TabularCell>>;

export interface TabularOptions {
  /** Prefix a text cell that could run as a formula; on unless a caller turns it off (design D7). */
  readonly textGuard?: boolean;
}

const BOM = '﻿';
const CRLF = '\r\n';
const NEEDS_QUOTES = /[",\r\n]/;

function quote(text: string): string {
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function cellText(column: TabularColumn, cell: TabularCell | undefined, guard: boolean): string {
  if (cell === null || cell === undefined) return '';
  switch (column.type) {
    case 'money':
    case 'number':
      if (typeof cell === 'number' && !Number.isInteger(cell)) {
        throw new RangeError(`TabularWriter: ${column.key} is not a whole number`);
      }
      return String(cell);
    case 'datetime':
      // `YYYY-MM-DD HH:mm` in Myanmar time (P8-RULE-08), from the instant.
      return toMmtIso(String(cell)).slice(0, 16).replace('T', ' ');
    case 'date':
    case 'time':
      return String(cell);
    case 'text':
    case 'list': {
      const text = String(cell);
      return guard ? String(guardFormula(text)) : text;
    }
  }
}

export const TabularWriter = {
  /**
   * UTF-8 with a BOM, `,` between cells, CRLF after every line (the last one too), a cell quoted when it holds
   * `,`, `"`, CR or LF with `"` doubled inside (RFC 4180 · P8-RULE-08).
   */
  toCsv(
    columns: readonly TabularColumn[],
    rows: readonly TabularRow[],
    options: TabularOptions = {},
  ): Buffer {
    const guard = options.textGuard ?? true;
    const lines = [
      columns.map((column) => quote(column.header)).join(','),
      ...rows.map((row) =>
        columns.map((column) => quote(cellText(column, row[column.key], guard))).join(','),
      ),
    ];
    return Buffer.from(`${BOM}${lines.join(CRLF)}${CRLF}`, 'utf8');
  },
};
