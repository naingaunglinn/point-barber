import type { Readable } from 'node:stream';

import { IMPORT_MAX_CELL_CHARS, IMPORT_MAX_COLUMNS, IMPORT_MAX_SCAN_ROWS } from '@point/shared';

// The one reader of tabular files (add-data-import design D2 · P8-RULE-07 · CG-PERF-02). `open` reads the
// header row and then streams the data rows; the caller stops after row 10,001 (D4). This part reads CSV;
// the XLSX reader comes with the part that adds exceljs (task 2.5).

/** The file cannot be read as a table: the validate phase ends FAILED `import_file_unreadable` and never retries. */
export class TabularFileUnreadable extends Error {
  constructor(readonly reason: string) {
    super(`The file cannot be read: ${reason}`);
    this.name = 'TabularFileUnreadable';
  }
}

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
   * `nonBlankRows` for data rows). A cell is cut at `IMPORT_MAX_CELL_CHARS + 1` characters, so a caller
   * sees `length > IMPORT_MAX_CELL_CHARS` and marks the row ERROR `too_big`.
   */
  readonly rows: AsyncIterable<string[]>;
}

const CSV_MIME_TYPE = 'text/csv';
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

/** RFC 4180: quoted fields, a doubled quote, CRLF / LF / CR, a line break inside quotes. */
async function* parseCsv(chunks: AsyncIterable<string>): AsyncGenerator<string[]> {
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let quoteSeen = false; // inside quotes, the previous character was `"`: a second one is a literal
  let skipLineFeed = false; // the previous character was a CR that ended a row
  let fieldStarted = false;

  const endField = () => {
    row.push(
      field.length > IMPORT_MAX_CELL_CHARS + 1 ? field.slice(0, IMPORT_MAX_CELL_CHARS + 1) : field,
    );
    field = '';
    fieldStarted = false;
  };

  for await (const chunk of chunks) {
    for (const char of chunk) {
      if (skipLineFeed) {
        skipLineFeed = false;
        if (char === '\n') continue;
      }
      if (inQuotes) {
        if (quoteSeen) {
          quoteSeen = false;
          if (char === '"') {
            if (field.length <= IMPORT_MAX_CELL_CHARS) field += '"';
            continue;
          }
          inQuotes = false; // the quote closed the field; this character is handled below
        } else if (char === '"') {
          quoteSeen = true;
          continue;
        } else {
          // Stop growing a cell once it is past its bound (CG-PERF-02).
          if (field.length <= IMPORT_MAX_CELL_CHARS) field += char;
          continue;
        }
      }
      if (char === '"' && field === '' && !fieldStarted) {
        inQuotes = true;
        fieldStarted = true;
      } else if (char === ',') {
        endField();
      } else if (char === '\r' || char === '\n') {
        endField();
        yield row;
        row = [];
        skipLineFeed = char === '\r';
      } else {
        fieldStarted = true;
        if (field.length <= IMPORT_MAX_CELL_CHARS) field += char;
      }
    }
  }
  if (inQuotes && !quoteSeen) throw new TabularFileUnreadable('unterminated_quote');
  if (fieldStarted || field !== '' || row.length > 0) {
    endField();
    yield row;
  }
}

function checked(cells: string[]): string[] {
  if (cells.length > IMPORT_MAX_COLUMNS) throw new TabularFileUnreadable('too_many_columns');
  return cells.map(unguardCell);
}

async function* scan(rows: AsyncIterator<string[]>, scanned: number): AsyncGenerator<string[]> {
  let count = scanned;
  for (;;) {
    const next = await rows.next();
    if (next.done === true) return;
    count += 1;
    if (count > IMPORT_MAX_SCAN_ROWS) throw new TabularFileUnreadable('too_many_scanned_rows');
    yield checked(next.value);
  }
}

async function openCsv(stream: Readable): Promise<OpenTable> {
  const rows = parseCsv(decodeText(stream))[Symbol.asyncIterator]();
  const first = await rows.next();
  if (first.done === true) throw new TabularFileUnreadable('no_header_row');
  const headers = checked(first.value).map((cell) => cell.trim());
  if (headers.every((header) => header === '')) throw new TabularFileUnreadable('no_header_row');
  return { headers, rows: scan(rows, 1) };
}

/** Skips the rows whose cells are all empty (DI11): they are not data rows and are not counted. */
export async function* nonBlankRows(rows: AsyncIterable<string[]>): AsyncGenerator<string[]> {
  for await (const row of rows) {
    if (row.some((cell) => cell.trim() !== '')) yield row;
  }
}

export const TabularReader = {
  /** Picks the reader from the stored `mime_type`; a type it cannot read is unreadable. */
  async open(source: TabularSource, _options: TabularOpenOptions = {}): Promise<OpenTable> {
    if (source.mime_type === CSV_MIME_TYPE) return openCsv(source.stream);
    throw new TabularFileUnreadable('unsupported_type');
  },
};
