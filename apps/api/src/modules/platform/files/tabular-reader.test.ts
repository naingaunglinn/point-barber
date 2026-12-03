import { Readable } from 'node:stream';

import {
  IMPORT_MAX_CELL_CHARS,
  IMPORT_MAX_COLUMNS,
  IMPORT_MAX_ROWS,
  IMPORT_MAX_SCAN_ROWS,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import { nonBlankRows, TabularFileUnreadable, TabularReader } from './tabular-reader.js';
import { TabularWriter } from './tabular-writer.js';

// CSV reading (add-data-import task 2.2 · design D2 · P8-RULE-07 · P8-RULE-03).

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
  const rows: string[][] = [];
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
    const rows: string[][] = [];
    for await (const row of nonBlankRows(table.rows)) {
      rows.push(row);
      if (rows.length > IMPORT_MAX_ROWS) break;
    }
    expect(rows).toHaveLength(IMPORT_MAX_ROWS + 1);
  });

  it('skips blank rows (empty lines and rows of empty cells) without counting them', async () => {
    const table = await TabularReader.open(source('name,phone\nA,1\n\n , \nB,2\n\n'));
    const rows: string[][] = [];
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
