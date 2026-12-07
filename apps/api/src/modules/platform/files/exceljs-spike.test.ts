import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';

import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

// SPIKE for add-data-import task 2.1 (design D2 · CG-DEP-03 · OPEN-CG-05). "No production code merged without
// the result": this file is the check that runs in CI on every build. Exit criteria of D2:
//   1. `exceljs` opens a 10,000-row `staff.xlsx` with a peak memory under 250 MB and in under 10 s;
//   2. the CSV cases of task 2.2 pass through its CSV reader (so no CSV parser is written by hand).
// The result and the exact version are recorded in VERSIONS.md (the `exceljs` row).

const ROWS = 10_000;
const MAX_SECONDS = 10;
const MAX_PEAK_RSS_BYTES = 250 * 1024 * 1024;

const SHEET = 'staff';
const COLUMNS = ['name', 'phone', 'notes', 'join_date', 'basic_salary', 'active'] as const;

async function buildStaffXlsx(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET);
  sheet.addRow([...COLUMNS]);
  for (let i = 0; i < ROWS; i += 1) {
    sheet.addRow([
      `Staff ${i}`,
      `09 4600 ${String(i).padStart(4, '0')}`,
      `ျမန်မာ note ${i}, with "quotes"`,
      new Date(Date.UTC(2026, 0, 1 + (i % 300))),
      300_000 + i,
      i % 2 === 0,
    ]);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

// The reader runs in a fresh Node process, so the peak RSS is the cost of opening the file and not the weight
// of the test runner and of the workbook the test built in memory.
const CHILD_SCRIPT = `
const { Readable } = require('node:stream');
const ExcelJS = require(process.argv[1]);
(async () => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  let peak = process.memoryUsage().rss;
  const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 5);
  const started = performance.now();
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([bytes]), {
    worksheets: 'emit', sharedStrings: 'cache', hyperlinks: 'ignore', styles: 'cache', entries: 'ignore',
  });
  let rows = 0;
  let lastName = '';
  for await (const worksheet of reader) {
    for await (const row of worksheet) { rows += 1; lastName = row.getCell(1).text; }
  }
  clearInterval(timer);
  peak = Math.max(peak, process.memoryUsage().rss);
  process.stdout.write(JSON.stringify({ rows, lastName, seconds: (performance.now() - started) / 1000, peak }));
})().catch((error) => { console.error(error); process.exit(1); });
`;

describe('exceljs spike (add-data-import 2.1): XLSX of 10,000 rows', () => {
  it('opens it with the streaming reader inside the time and memory bounds', async () => {
    const bytes = await buildStaffXlsx();
    const exceljsPath = createRequire(import.meta.url).resolve('exceljs');

    const result = spawnSync(process.execPath, ['-e', CHILD_SCRIPT, exceljsPath], {
      input: bytes,
      maxBuffer: 1024 * 1024,
      timeout: 60_000,
    });
    expect(result.status, String(result.stderr)).toBe(0);
    const read = JSON.parse(String(result.stdout)) as {
      rows: number;
      lastName: string;
      seconds: number;
      peak: number;
    };

    console.info(
      `[spike 2.1] ${read.rows} rows, ${read.seconds.toFixed(2)} s, peak RSS ${(read.peak / 1024 / 1024).toFixed(0)} MB, file ${(bytes.length / 1024).toFixed(0)} KB`,
    );
    expect(read.rows).toBe(ROWS + 1);
    expect(read.lastName).toBe(`Staff ${ROWS - 1}`);
    expect(read.seconds).toBeLessThan(MAX_SECONDS);
    expect(read.peak).toBeLessThan(MAX_PEAK_RSS_BYTES);
  }, 90_000);
});

async function readCsv(chunks: Array<Buffer | string>, parserOptions?: Record<string, unknown>) {
  const workbook = new ExcelJS.Workbook();
  // `map` keeps every cell as text: the default would turn `09 4600` look-alikes into numbers or dates.
  const sheet = await workbook.csv.read(Readable.from(chunks), {
    map: (cell: string) => cell,
    parserOptions,
  });
  const rows: string[][] = [];
  for (let n = 1; n <= sheet.rowCount; n += 1) {
    rows.push((sheet.getRow(n).values as unknown[]).slice(1).map((cell) => String(cell ?? '')));
  }
  return rows;
}

describe('exceljs spike (add-data-import 2.1): the CSV cases of task 2.2', () => {
  it('reads UTF-8 with and without a byte-order mark', async () => {
    const plain = await readCsv([Buffer.from('name,phone\r\nKo Phyo,09 4600 3344\r\n')]);
    expect(plain).toEqual([
      ['name', 'phone'],
      ['Ko Phyo', '09 4600 3344'],
    ]);
    const bom = await readCsv([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('name\nA\n')]);
    expect(bom).toEqual([['name'], ['A']]);
  });

  it('reads a quoted comma, a doubled quote, a line break in quotes and Myanmar text', async () => {
    const rows = await readCsv([
      Buffer.from('name,notes\n"Aung, Ko","He said ""hi"""\n"Line\r\nbreak",ျမန်မာ\n'),
    ]);
    expect(rows).toEqual([
      ['name', 'notes'],
      ['Aung, Ko', 'He said "hi"'],
      ['Line\r\nbreak', 'ျမန်မာ'],
    ]);
  });

  it('reads UTF-16 LE only when told its encoding, and not UTF-16 BE at all', async () => {
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('a,b\r\n1,2\r\n', 'utf16le')]);
    expect(await readCsv([le], { encoding: 'utf16le' })).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    // Node's decoder has no UTF-16 BE: the caller must transcode to UTF-8 first (done in TabularReader).
    const be = Buffer.from(le.subarray(2));
    be.swap16();
    const garbled = await readCsv([Buffer.concat([Buffer.from([0xfe, 0xff]), be])], {
      encoding: 'utf16le',
    });
    expect(garbled[0]).not.toEqual(['a', 'b']);
  });

  it('stops at `maxRows` and rejects an unterminated quote', async () => {
    expect(await readCsv([Buffer.from('a\n1\n2\n3\n')], { maxRows: 3 })).toHaveLength(3);
    await expect(readCsv([Buffer.from('a,b\n"open,1\n')])).rejects.toThrow(/Parse Error/);
  });
});
