import { ReadStream } from 'node:fs';
import { type Duplex, Readable } from 'node:stream';

import { IMPORT_MAX_CELL_CHARS, IMPORT_MAX_COLUMNS, IMPORT_MAX_SCAN_ROWS } from '@point/shared';
import ExcelJS from 'exceljs';

// The one reader of tabular files (add-data-import design D2 · P8-RULE-07 · CG-PERF-02). `open` reads the
// header row and then yields the data rows; the caller stops after row 10,001 (D4). CSV goes through the CSV
// reader of exceljs and XLSX through its streaming reader (task 2.1: see `exceljs-spike.test.ts` and the
// `exceljs` row of VERSIONS.md); the only code here is the byte-order-mark decoding, which exceljs lacks for
// UTF-16 BE, and the bounds.

/** The file cannot be read as a table: the validate phase ends FAILED `import_file_unreadable` and never retries. */
export class TabularFileUnreadable extends Error {
  constructor(
    readonly reason: string,
    cause?: unknown,
  ) {
    super(`The file cannot be read: ${reason}`, { cause });
    this.name = 'TabularFileUnreadable';
  }
}

/**
 * One cell as the file holds it. Text is text. A number is an XLSX numeric cell as it is stored, and an XLSX
 * date cell is its Excel serial day number (D3: `date` reads a serial, `phone` refuses a numeric cell). A CSV
 * cell is always text.
 */
export type ImportCell = string | number;

export interface TabularSource {
  readonly stream: Readable;
  /** The stored `mime_type` of the attachment; the reader is picked from it, never from a file name. */
  readonly mime_type: string;
}

export interface TabularOpenOptions {
  /** XLSX only: the sheet to read, else the first one. */
  readonly sheet_name?: string | null;
}

export interface OpenTable {
  readonly headers: string[];
  /**
   * Every physical row after the header, blank rows included (they count toward the scan bound; use
   * `nonBlankRows` for data rows). A text cell is cut at `IMPORT_MAX_CELL_CHARS + 1` characters, so a caller
   * sees `length > IMPORT_MAX_CELL_CHARS` and marks the row ERROR `too_big`.
   */
  readonly rows: AsyncIterable<ImportCell[]>;
}

const CSV_MIME_TYPE = 'text/csv';
const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FORMULA_APOSTROPHE = /^'(?=[=+\-@\t\r])/;

/** DI4 = A: the export guard puts `'` before a formula character; reading takes one such `'` off again. */
function unguardCell(cell: string): string {
  return cell.replace(FORMULA_APOSTROPHE, '');
}

function encodingOf(head: Buffer): string {
  if (head.length >= 2 && head[0] === 0xff && head[1] === 0xfe) return 'utf-16le';
  if (head.length >= 2 && head[0] === 0xfe && head[1] === 0xff) return 'utf-16be';
  return 'utf-8';
}

/** Decodes the stream by its byte-order mark (none = UTF-8); bytes that are not valid in it are unreadable. */
async function* decodeText(stream: Readable): AsyncGenerator<string> {
  let decoder: InstanceType<typeof TextDecoder> | undefined;
  let pending: Buffer = Buffer.alloc(0);
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      if (decoder === undefined) {
        pending = Buffer.concat([pending, bytes]);
        if (pending.length < 2) continue;
        decoder = new TextDecoder(encodingOf(pending), { fatal: true });
        yield decoder.decode(pending, { stream: true });
        pending = Buffer.alloc(0);
      } else {
        yield decoder.decode(bytes, { stream: true });
      }
    }
    decoder ??= new TextDecoder(encodingOf(pending), { fatal: true });
    yield decoder.decode(pending);
  } catch (error) {
    if (error instanceof TypeError) throw new TabularFileUnreadable('invalid_encoding');
    throw error;
  }
}

const SERIAL_OF_UNIX_EPOCH = 25_569; // Excel's day number of 1970-01-01
const DAY_MS = 86_400_000;

function clean(cell: string): string {
  return unguardCell(
    cell.length > IMPORT_MAX_CELL_CHARS + 1 ? cell.slice(0, IMPORT_MAX_CELL_CHARS + 1) : cell,
  );
}

/** An XLSX date cell as its Excel serial day number (exceljs has already applied the 1900 / 1904 system). */
function serialOf(date: Date): ImportCell {
  const ms = date.getTime();
  return Number.isNaN(ms) ? '' : Math.floor(ms / DAY_MS) + SERIAL_OF_UNIX_EPOCH;
}

function cellOf(value: ExcelJS.CellValue): ImportCell {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return clean(value);
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value instanceof Date) return serialOf(value);
  if ('richText' in value) return clean(value.richText.map((part) => part.text).join(''));
  if ('formula' in value || 'sharedFormula' in value) {
    return value.result === undefined ? '' : cellOf(value.result as ExcelJS.CellValue);
  }
  if ('hyperlink' in value) return clean(String(value.text));
  if ('error' in value) return value.error;
  return '';
}

function checked(cells: ImportCell[]): ImportCell[] {
  let width = cells.length;
  while (width > 0 && cells[width - 1] === '') width -= 1;
  if (width > IMPORT_MAX_COLUMNS) throw new TabularFileUnreadable('too_many_columns');
  return cells;
}

function headersOf(cells: ImportCell[] | undefined): string[] {
  const headers = checked(cells ?? []).map((cell) => String(cell).trim());
  if (headers.every((header) => header === '')) throw new TabularFileUnreadable('no_header_row');
  return headers;
}

async function* listOf(rows: ImportCell[][]): AsyncGenerator<ImportCell[]> {
  for (const row of rows) yield checked(row);
}

/** CSV is read as text only (`map` keeps every cell, so `09 4600 3344` never becomes a number or a date). */
async function openCsv(input: Readable): Promise<OpenTable> {
  const utf8 = Readable.from(decodeText(input));
  const failed = new Promise<never>((_resolve, reject) => {
    utf8.once('error', reject);
  });
  try {
    const sheet = await Promise.race([
      new ExcelJS.Workbook().csv.read(utf8, {
        map: (cell: string) => cell,
        // One row past the bound, so a file over it can be told from one at it.
        parserOptions: { maxRows: IMPORT_MAX_SCAN_ROWS + 1 },
      }),
      failed,
    ]);
    if (sheet.rowCount > IMPORT_MAX_SCAN_ROWS) {
      throw new TabularFileUnreadable('too_many_scanned_rows');
    }
    const rows: ImportCell[][] = [];
    for (let at = 1; at <= sheet.rowCount; at += 1) {
      const values = sheet.getRow(at).values as unknown[];
      rows.push(
        Array.from(values.slice(1), (cell) => (typeof cell === 'string' ? clean(cell) : '')),
      );
    }
    const headers = headersOf(rows.shift());
    return { headers, rows: listOf(rows) };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Parse Error')) {
      throw new TabularFileUnreadable('malformed_csv');
    }
    throw error;
  } finally {
    utf8.destroy();
    input.destroy();
  }
}

interface SheetReader {
  readonly name: string;
  [Symbol.asyncIterator](): AsyncIterator<ExcelJS.Row>;
}

/** A sheet passed over: what exceljs reads it from (`WorksheetReader.iterator`: a temp file stream or the zip entry). */
interface SkippedSheet {
  readonly iterator?: unknown;
}

/** The sheet to read: `sheet_name`, else the first one the workbook lists. */
function wanted(reader: ExcelJS.stream.xlsx.WorkbookReader, sheetName: string | null | undefined) {
  return (sheet: SheetReader): boolean => {
    if (sheetName !== null && sheetName !== undefined && sheetName !== '') {
      return sheet.name === sheetName;
    }
    // The workbook model exists once its workbook.xml is read, before the first sheet is emitted.
    const listed = (reader.model as { sheets?: Array<{ name: string }> } | undefined)?.sheets;
    return listed === undefined || listed.length === 0 || listed[0]?.name === sheet.name;
  };
}

function rowCells(row: ExcelJS.Row): ImportCell[] {
  const cells: ImportCell[] = [];
  for (let col = 1; col <= row.cellCount; col += 1) cells.push(cellOf(row.getCell(col).value));
  return checked(cells);
}

/** Watches the storage stream: its failure is the bucket's (the job retries), not the file's. */
interface SourceWatch {
  /** Rejects when the stream fails: the zip reader of exceljs never passes a failure of its input on. */
  guard<T>(pending: Promise<T>): Promise<T>;
  /** The failure of the stream, else a bad file. */
  verdict(error: unknown): unknown;
}

function watch(input: Readable): SourceWatch {
  let failure: unknown;
  const failed = new Promise<never>((_resolve, reject) => {
    input.once('error', (error: unknown) => {
      failure = error;
      reject(error);
    });
  });
  failed.catch(() => undefined);
  return {
    guard: (pending) => Promise.race([pending, failed]),
    verdict: (error) => {
      if (error instanceof TabularFileUnreadable) return error;
      return failure ?? new TabularFileUnreadable('invalid_xlsx', error);
    },
  };
}

/**
 * `unzipper` (under the streaming reader of exceljs) emits 'end' as soon as its input is all written, even when
 * entries are still buffered unread. exceljs stops at that 'end', and a sheet stored before `sharedStrings.xml`
 * (buffered to a temp file, an await) lost the strings that follow it: the header row read empty whenever the
 * input finished first. This holds the early 'end' back until the entries are read.
 */
function holdEarlyEnd(input: Readable): void {
  const pipe = input.pipe.bind(input) as (zip: Duplex, options?: { end?: boolean }) => Duplex;
  (input as { pipe: unknown }).pipe = (zip: Duplex, options?: { end?: boolean }) => {
    const emit = zip.emit.bind(zip);
    let held = false;
    const release = () => {
      if (held && !zip.destroyed && zip.readableLength === 0) {
        held = false;
        emit('end');
      }
    };
    zip.emit = (event: string | symbol, ...args: unknown[]) => {
      if (event !== 'end' || zip.readableLength === 0) return emit(event, ...args);
      if (!held) zip.on('data', () => queueMicrotask(release));
      held = true;
      return true;
    };
    return pipe(zip, options);
  };
}

async function* xlsxRows(
  rows: AsyncIterator<ExcelJS.Row>,
  input: Readable,
  source: SourceWatch,
): AsyncGenerator<ImportCell[]> {
  try {
    let last = 1;
    for (;;) {
      const next = await source.guard(rows.next());
      if (next.done === true) return;
      const row = next.value;
      if (row.number > IMPORT_MAX_SCAN_ROWS)
        throw new TabularFileUnreadable('too_many_scanned_rows');
      // A row the file leaves out is a blank physical row: it counts toward the scan bound.
      while (last + 1 < row.number) {
        last += 1;
        yield [];
      }
      last = row.number;
      yield rowCells(row);
    }
  } catch (error) {
    throw source.verdict(error);
  } finally {
    input.destroy();
  }
}

async function openXlsx(input: Readable, sheetName: string | null | undefined): Promise<OpenTable> {
  const source = watch(input);
  holdEarlyEnd(input);
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(input, {
    worksheets: 'emit',
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    styles: 'cache',
    entries: 'ignore',
  });
  try {
    const isWanted = wanted(reader, sheetName);
    let target: SheetReader | undefined;
    // Not `for await ... break`: leaving the loop closes the zip stream under the sheet that was found.
    const sheets = reader[Symbol.asyncIterator]();
    for (let next = await source.guard(sheets.next()); next.done !== true;) {
      if (isWanted(next.value as unknown as SheetReader)) {
        target = next.value as unknown as SheetReader;
        break;
      }
      // A sheet stored before the shared strings is buffered to a temp file, which `next()` deletes while the
      // sheet's read stream may still be opening: its ENOENT would be an uncaught error. Close that stream.
      const skipped = (next.value as unknown as SkippedSheet).iterator;
      const buffered = skipped instanceof ReadStream ? skipped : undefined;
      buffered?.on('error', () => undefined);
      next = await source.guard(sheets.next());
      buffered?.destroy();
    }
    if (target === undefined) throw new TabularFileUnreadable('sheet_not_found');
    const rows = target[Symbol.asyncIterator]();
    const first = await source.guard(rows.next());
    if (first.done === true || first.value.number !== 1) {
      throw new TabularFileUnreadable('no_header_row');
    }
    return { headers: headersOf(rowCells(first.value)), rows: xlsxRows(rows, input, source) };
  } catch (error) {
    input.destroy();
    throw source.verdict(error);
  }
}

/** Skips the rows whose cells are all empty (DI11): they are not data rows and are not counted. */
export async function* nonBlankRows(
  rows: AsyncIterable<ImportCell[]>,
): AsyncGenerator<ImportCell[]> {
  for await (const row of rows) {
    if (row.some((cell) => typeof cell === 'number' || cell.trim() !== '')) yield row;
  }
}

export const TabularReader = {
  /** Picks the reader from the stored `mime_type`; a type it cannot read is unreadable. */
  async open(source: TabularSource, options: TabularOpenOptions = {}): Promise<OpenTable> {
    if (source.mime_type === CSV_MIME_TYPE) return openCsv(source.stream);
    if (source.mime_type === XLSX_MIME_TYPE) return openXlsx(source.stream, options.sheet_name);
    throw new TabularFileUnreadable('unsupported_type');
  },
};
