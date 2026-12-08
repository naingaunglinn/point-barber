import { Readable } from 'node:stream';

import {
  IMPORT_MAX_CELL_CHARS,
  IMPORT_MAX_COLUMNS,
  IMPORT_MAX_ROWS,
  IMPORT_MAX_SCAN_ROWS,
} from '@point/shared';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import {
  type ImportCell,
  nonBlankRows,
  TabularFileUnreadable,
  TabularReader,
} from './tabular-reader.js';
import { TabularWriter } from './tabular-writer.js';

// CSV reading (add-data-import task 2.2) and XLSX reading (task 2.4) · design D2 · P8-RULE-07 · P8-RULE-03.

const CSV = 'text/csv';

function source(bytes: Buffer | string, mime_type = CSV, chunkSize = Number.POSITIVE_INFINITY) {
  const buffer = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes;
  const chunks: Buffer[] = [];
  for (let at = 0; at < buffer.length; at += Math.min(chunkSize, buffer.length)) {
    chunks.push(buffer.subarray(at, at + chunkSize));
  }
  return { stream: Readable.from(chunks), mime_type };
}

async function readAll(bytes: Buffer | string, chunkSize?: number) {
  const table = await TabularReader.open(source(bytes, CSV, chunkSize));
  const rows: ImportCell[][] = [];
  for await (const row of table.rows) rows.push(row);
  return { headers: table.headers, rows };
}

function utf16(text: string, order: 'le' | 'be'): Buffer {
  const le = Buffer.from(text, 'utf16le');
  if (order === 'le') return Buffer.concat([Buffer.from([0xff, 0xfe]), le]);
  const be = Buffer.from(le);
  be.swap16();
  return Buffer.concat([Buffer.from([0xfe, 0xff]), be]);
}

describe('TabularReader CSV', () => {
  it('reads UTF-8 without a byte-order mark', async () => {
    expect(await readAll('name,phone\nKo Phyo,09 4600 3344\n')).toEqual({
      headers: ['name', 'phone'],
      rows: [['Ko Phyo', '09 4600 3344']],
    });
  });

  it('reads UTF-8 with a byte-order mark and keeps it out of the first header', async () => {
    const bytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('name,phone\r\nA,1\r\n'),
    ]);
    expect(await readAll(bytes)).toEqual({ headers: ['name', 'phone'], rows: [['A', '1']] });
  });

  it.each(['le', 'be'] as const)('reads UTF-16 %s with its byte-order mark', async (order) => {
    const bytes = utf16('name,notes\r\nMa Hla,ျမန်မာ\r\n', order);
    expect(await readAll(bytes)).toEqual({
      headers: ['name', 'notes'],
      rows: [['Ma Hla', 'ျမန်မာ']],
    });
  });

  it('reads CRLF, LF and a lone CR the same way, with or without a last line break', async () => {
    const expected = {
      headers: ['a', 'b'],
      rows: [
        ['1', '2'],
        ['3', '4'],
      ],
    };
    expect(await readAll('a,b\r\n1,2\r\n3,4\r\n')).toEqual(expected);
    expect(await readAll('a,b\n1,2\n3,4')).toEqual(expected);
    expect(await readAll('a,b\r1,2\r3,4\r')).toEqual(expected);
  });

  it('reads a quoted field with a comma, a doubled quote and a line break inside', async () => {
    const text = 'name,notes\n"Aung, Ko","He said ""hi"""\n"Line\r\nbreak",x\n';
    expect(await readAll(text)).toEqual({
      headers: ['name', 'notes'],
      rows: [
        ['Aung, Ko', 'He said "hi"'],
        ['Line\r\nbreak', 'x'],
      ],
    });
  });

  it('gives the same rows when the bytes arrive one at a time (splits inside a character, CRLF and quotes)', async () => {
    const text = 'name,notes\r\n"A ""q"", b",ျမန်မာ\r\nC,"d\r\ne"\r\n';
    const whole = await readAll(text);
    expect(await readAll(text, 1)).toEqual(whole);
    expect(whole.rows).toEqual([
      ['A "q", b', 'ျမန်မာ'],
      ['C', 'd\r\ne'],
    ]);
  });

  it('reads a Myanmar text cell', async () => {
    const { rows } = await readAll('name\nမသီရိ\n');
    expect(rows).toEqual([['မသီရိ']]);
  });

  it('reads a header-only file as no rows', async () => {
    expect(await readAll('name,phone,notes\r\n')).toEqual({
      headers: ['name', 'phone', 'notes'],
      rows: [],
    });
  });

  it('yields every row so the caller can stop after the 10,001st', async () => {
    const lines = ['name', ...Array.from({ length: IMPORT_MAX_ROWS + 1 }, (_, i) => `row ${i}`)];
    const table = await TabularReader.open(source(lines.join('\n')));
    const rows: ImportCell[][] = [];
    for await (const row of nonBlankRows(table.rows)) {
      rows.push(row);
      if (rows.length > IMPORT_MAX_ROWS) break;
    }
    expect(rows).toHaveLength(IMPORT_MAX_ROWS + 1);
  });

  it('skips blank rows (empty lines and rows of empty cells) without counting them', async () => {
    const table = await TabularReader.open(source('name,phone\nA,1\n\n , \nB,2\n\n'));
    const rows: ImportCell[][] = [];
    for await (const row of nonBlankRows(table.rows)) rows.push(row);
    expect(rows).toEqual([
      ['A', '1'],
      ['B', '2'],
    ]);
  });

  it('removes one leading apostrophe the export guard put before a formula character', async () => {
    const { rows } = await readAll("name,notes\n'=1+1,'+5\n'@x,''=y\n'plain,'a\n");
    expect(rows).toEqual([
      ['=1+1', '+5'],
      ['@x', "''=y"],
      ["'plain", "'a"],
    ]);
  });

  it('round-trips the guarded text of the writer', async () => {
    const columns = [{ key: 'name', header: 'name', type: 'text' as const }];
    const bytes = TabularWriter.toCsv(columns, [
      { name: '=1+1' },
      { name: '-5' },
      { name: 'Ko Aung' },
    ]);
    expect((await readAll(bytes)).rows).toEqual([['=1+1'], ['-5'], ['Ko Aung']]);
  });

  it('cuts a cell past the bound at one character over it, so the caller can see it is too long', async () => {
    const long = 'x'.repeat(IMPORT_MAX_CELL_CHARS + 500);
    const exact = 'y'.repeat(IMPORT_MAX_CELL_CHARS);
    const { rows } = await readAll(`a,b,c\n${long},"${long}",${exact}\n`);
    expect(rows[0]?.[0]).toHaveLength(IMPORT_MAX_CELL_CHARS + 1);
    expect(rows[0]?.[1]).toHaveLength(IMPORT_MAX_CELL_CHARS + 1);
    expect(rows[0]?.[2]).toHaveLength(IMPORT_MAX_CELL_CHARS);
  });

  it('refuses a header with more than 100 columns', async () => {
    const header = Array.from({ length: IMPORT_MAX_COLUMNS + 1 }, (_, i) => `c${i}`).join(',');
    await expect(TabularReader.open(source(`${header}\n`))).rejects.toBeInstanceOf(
      TabularFileUnreadable,
    );
    const ok = Array.from({ length: IMPORT_MAX_COLUMNS }, (_, i) => `c${i}`).join(',');
    await expect(TabularReader.open(source(`${ok}\n`))).resolves.toBeDefined();
  });

  it('stops at 50,000 physical rows, blank rows included', async () => {
    const atBound = `name\n${'\n'.repeat(IMPORT_MAX_SCAN_ROWS - 1)}`;
    await expect(readAll(atBound)).resolves.toBeDefined();
    const over = `name\nA\n${'\n'.repeat(IMPORT_MAX_SCAN_ROWS)}`;
    await expect(readAll(over)).rejects.toBeInstanceOf(TabularFileUnreadable);
  });

  it('refuses an empty file, a blank header row, an unterminated quote and bytes invalid in UTF-8', async () => {
    await expect(TabularReader.open(source(''))).rejects.toBeInstanceOf(TabularFileUnreadable);
    await expect(TabularReader.open(source('\n,\nA,B\n'))).rejects.toBeInstanceOf(
      TabularFileUnreadable,
    );
    await expect(readAll('name\n"open\n')).rejects.toBeInstanceOf(TabularFileUnreadable);
    await expect(readAll(Buffer.from([0x6e, 0x0a, 0xff, 0xfe, 0xfd]))).rejects.toBeInstanceOf(
      TabularFileUnreadable,
    );
  });

  it('refuses a type it cannot read', async () => {
    await expect(TabularReader.open(source('x', 'application/pdf'))).rejects.toBeInstanceOf(
      TabularFileUnreadable,
    );
  });
});

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// Excel's serial day number of 2026-10-05 (the writer stores a date as a serial; the reader gives it back).
const SERIAL_2026_10_05 = Date.UTC(2026, 9, 5) / 86_400_000 + 25_569;

/**
 * exceljs writes `xl/workbook.xml` last in the ZIP; Excel, LibreOffice and Google write it first, and the
 * streaming reader of exceljs needs it first when a workbook has more than one sheet. The files of these
 * tests are rewritten in that order (entries are copied as they are, not inflated).
 */
function workbookFirst(zip: Buffer): Buffer {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const entries: Array<{ name: string; head: Buffer; data: Buffer }> = [];
  for (let i = 0; i < count; i += 1) {
    const [nameLength, extraLength, commentLength] = [
      zip.readUInt16LE(at + 28),
      zip.readUInt16LE(at + 30),
      zip.readUInt16LE(at + 32),
    ];
    const local = zip.readUInt32LE(at + 42);
    const size = zip.readUInt32LE(at + 20);
    const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    entries.push({
      name: zip.toString('utf8', at + 46, at + 46 + nameLength),
      // method, time, date, crc, compressed size, size: the same fields of the central entry
      head: Buffer.from(zip.subarray(at + 10, at + 28)),
      data: zip.subarray(dataAt, dataAt + size),
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  const first = (name: string) => (name.endsWith('workbook.xml') ? 0 : 1);
  entries.sort((a, b) => first(a.name) - first(b.name));

  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    entry.head.copy(localHeader, 8); // method .. size (flags stay 0: sizes are in the header)
    localHeader.writeUInt16LE(name.length, 26);
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    entry.head.copy(centralHeader, 10);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    central.push(centralHeader, name);
    parts.push(localHeader, name, entry.data);
    offset += 30 + name.length + entry.data.length;
  }
  const centralBytes = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBytes.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBytes, eocd]);
}

async function workbookBytes(build: (workbook: ExcelJS.Workbook) => void): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  build(workbook);
  return workbookFirst(Buffer.from(await workbook.xlsx.writeBuffer()));
}

async function readXlsx(bytes: Buffer, sheet_name?: string) {
  const table = await TabularReader.open(source(bytes, XLSX), { sheet_name });
  const rows: ImportCell[][] = [];
  for await (const row of table.rows) rows.push(row);
  return { headers: table.headers, rows };
}

describe('TabularReader XLSX', () => {
  it('reads the first sheet, text cells as text and numbers as numbers', async () => {
    const bytes = await workbookBytes((workbook) => {
      const first = workbook.addWorksheet('staff');
      first.addRow(['name', 'phone', 'price']);
      first.addRow(['Ko Phyo', '09 4600 3344', 5000]);
      first.addRow(['ျမန်မာ', 9_946_003_344, 5000.5]);
      workbook.addWorksheet('other').addRow(['x']);
    });
    expect(await readXlsx(bytes)).toEqual({
      headers: ['name', 'phone', 'price'],
      rows: [
        ['Ko Phyo', '09 4600 3344', 5000],
        ['ျမန်မာ', 9_946_003_344, 5000.5],
      ],
    });
  });

  it('reads `sheet_name` when found and refuses it when not found', async () => {
    const bytes = await workbookBytes((workbook) => {
      workbook.addWorksheet('first').addRow(['a']);
      const second = workbook.addWorksheet('second');
      second.addRow(['b']);
      second.addRow(['2']);
    });
    expect(await readXlsx(bytes, 'second')).toEqual({ headers: ['b'], rows: [['2']] });
    await expect(readXlsx(bytes, 'third')).rejects.toBeInstanceOf(TabularFileUnreadable);
    // A passed-over sheet's temp file is deleted as the reader moves on; an ENOENT of its stream would surface
    // as an uncaught error a few ticks later, so give it the time to show inside this test.
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  it('reads the shared strings of a sheet stored before them when the whole file arrives at once', async () => {
    // exceljs buffers such a sheet to a temp file; the zip reader used to report its end as soon as its input was
    // written, so the strings behind the sheet were never read and the header row came out empty.
    const bytes = await workbookBytes((workbook) => {
      const first = workbook.addWorksheet('staff');
      first.addRow(['name', 'phone']);
      first.addRow(['Ko Phyo', '09 4600 3344']);
      workbook.addWorksheet('other').addRow(['x']);
    });
    for (const chunkSize of [Number.POSITIVE_INFINITY, 1024, 64]) {
      const table = await TabularReader.open(source(bytes, XLSX, chunkSize));
      const rows: ImportCell[][] = [];
      for await (const row of table.rows) rows.push(row);
      expect({ headers: table.headers, rows }).toEqual({
        headers: ['name', 'phone'],
        rows: [['Ko Phyo', '09 4600 3344']],
      });
    }
  });

  it('gives a date cell as its Excel serial number and a formula cell as its shown result', async () => {
    const bytes = await workbookBytes((workbook) => {
      const sheet = workbook.addWorksheet('s');
      sheet.addRow(['joined', 'total', 'label', 'flag']);
      sheet.addRow([
        new Date(Date.UTC(2026, 9, 5)),
        { formula: '2+3', result: 5 },
        { formula: '"a"&"b"', result: 'ab' },
        true,
      ]);
    });
    expect((await readXlsx(bytes)).rows).toEqual([[SERIAL_2026_10_05, 5, 'ab', 'true']]);
  });

  it('counts a row the file leaves out and a trailing empty row as blank rows', async () => {
    const bytes = await workbookBytes((workbook) => {
      const sheet = workbook.addWorksheet('s');
      sheet.addRow(['name']);
      sheet.addRow(['A']);
      sheet.getRow(5).values = ['B'];
      sheet.getRow(6).values = ['', ''];
    });
    const { rows } = await readXlsx(bytes);
    expect(rows).toEqual([['A'], [], [], ['B'], ['', '']]);
    const table = await TabularReader.open(source(bytes, XLSX));
    const data: ImportCell[][] = [];
    for await (const row of nonBlankRows(table.rows)) data.push(row);
    expect(data).toEqual([['A'], ['B']]);
  });

  it('removes the export guard apostrophe and cuts a long text cell', async () => {
    const long = 'x'.repeat(IMPORT_MAX_CELL_CHARS + 500);
    const bytes = await workbookBytes((workbook) => {
      const sheet = workbook.addWorksheet('s');
      sheet.addRow(['name', 'notes']);
      sheet.addRow(["'=1+1", long]);
    });
    const { rows } = await readXlsx(bytes);
    expect(rows[0]?.[0]).toBe('=1+1');
    expect(String(rows[0]?.[1])).toHaveLength(IMPORT_MAX_CELL_CHARS + 1);
  });

  it('refuses a header with more than 100 columns and a sheet with no header row', async () => {
    const wide = await workbookBytes((workbook) => {
      workbook
        .addWorksheet('s')
        .addRow(Array.from({ length: IMPORT_MAX_COLUMNS + 1 }, (_, i) => `c${i}`));
    });
    await expect(readXlsx(wide)).rejects.toBeInstanceOf(TabularFileUnreadable);
    const noHeader = await workbookBytes((workbook) => {
      workbook.addWorksheet('s').getRow(3).values = ['late'];
    });
    await expect(readXlsx(noHeader)).rejects.toBeInstanceOf(TabularFileUnreadable);
  });

  it('refuses a workbook that cannot be opened and a ZIP without a workbook', async () => {
    await expect(readXlsx(Buffer.from('not a zip file at all'))).rejects.toBeInstanceOf(
      TabularFileUnreadable,
    );
    const emptyZip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(18)]);
    await expect(readXlsx(emptyZip)).rejects.toBeInstanceOf(TabularFileUnreadable);
  });

  it('passes a failure of the storage stream on, so the job retries', async () => {
    const stream = new Readable({
      read() {
        this.destroy(new Error('bucket timeout'));
      },
    });
    await expect(TabularReader.open({ stream, mime_type: XLSX })).rejects.toThrow('bucket timeout');
  });
});
