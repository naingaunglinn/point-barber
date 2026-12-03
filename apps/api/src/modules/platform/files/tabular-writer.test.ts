import { describe, expect, it } from 'vitest';

import { type TabularColumn, TabularWriter } from './tabular-writer.js';

// add-data-export task 2.5 — specs "A CSV file is UTF-8 with a BOM and quoted by RFC 4180" and "A text cell
// that could run as a formula is prefixed" (P8-RULE-08 · ADR-015 decision 5 · D-PLT-04 · D-PLT-05 ·
// CG-SEC-04).

const NOTE_AMOUNT: TabularColumn[] = [
  { key: 'note', header: 'Note', type: 'text' },
  { key: 'amount', header: 'Amount', type: 'money' },
];

const csv = (buffer: Buffer): string => buffer.toString('utf8');

describe('TabularWriter.toCsv', () => {
  it('starts with the bytes EF BB BF and ends every line, the last too, with CRLF', () => {
    const file = TabularWriter.toCsv(NOTE_AMOUNT, [{ note: 'Cut', amount: 8000 }]);
    expect([...file.subarray(0, 3)]).toStrictEqual([0xef, 0xbb, 0xbf]);
    expect(csv(file)).toBe('﻿Note,Amount\r\nCut,8000\r\n');
  });

  it('Scenario: Quoting and money — `Cut, "fade"` and 11,000 as an integer', () => {
    const file = TabularWriter.toCsv(NOTE_AMOUNT, [{ note: 'Cut, "fade"', amount: 11000 }]);
    expect(csv(file)).toContain('"Cut, ""fade""",11000\r\n');
  });

  it('quotes a cell with a CR or an LF, and leaves a plain cell bare', () => {
    const file = TabularWriter.toCsv(NOTE_AMOUNT, [
      { note: 'two\nlines', amount: 1 },
      { note: 'a\rb', amount: 2 },
      { note: 'plain', amount: 3 },
    ]);
    expect(csv(file)).toBe('﻿Note,Amount\r\n"two\nlines",1\r\n"a\rb",2\r\nplain,3\r\n');
  });

  it('Scenario: The BOM and Myanmar text — the name is written as UTF-8', () => {
    const file = TabularWriter.toCsv(NOTE_AMOUNT, [{ note: 'မသီရိ', amount: 0 }]);
    expect(file.includes(Buffer.from('မသီရိ', 'utf8'))).toBe(true);
    expect(csv(file)).toContain('မသီရိ,0');
  });

  it('writes money and numbers as integers, a bigint without a separator, and null as an empty cell', () => {
    const columns: TabularColumn[] = [
      { key: 'a', header: 'A', type: 'money' },
      { key: 'b', header: 'B', type: 'number' },
      { key: 'c', header: 'C', type: 'money' },
    ];
    const file = TabularWriter.toCsv(columns, [{ a: -3000, b: 1234567, c: null }]);
    expect(csv(file)).toContain('-3000,1234567,\r\n');
    expect(csv(TabularWriter.toCsv(columns, [{ a: 12345678901234567890n, b: 0, c: 0 }]))).toContain(
      '12345678901234567890,0,0',
    );
  });

  it('refuses a money cell that is not a whole number', () => {
    expect(() => TabularWriter.toCsv(NOTE_AMOUNT, [{ note: 'x', amount: 10.5 }])).toThrow(
      'amount is not a whole number',
    );
  });

  it('writes a date as YYYY-MM-DD, a time as HH:mm and a timestamp in Myanmar time', () => {
    const columns: TabularColumn[] = [
      { key: 'day', header: 'Date', type: 'date' },
      { key: 'time', header: 'Time', type: 'time' },
      { key: 'at', header: 'At', type: 'datetime' },
    ];
    // 2026-10-05T04:30:00Z is 11:00 AM in Myanmar; 2026-10-04T17:30:00Z is 12:00 AM on 05/Oct.
    const file = TabularWriter.toCsv(columns, [
      { day: '2026-10-05', time: '11:00', at: '2026-10-05T04:30:00Z' },
      { day: '2026-10-05', time: '00:00', at: '2026-10-04T17:30:00Z' },
    ]);
    expect(csv(file)).toBe(
      '﻿Date,Time,At\r\n2026-10-05,11:00,2026-10-05 11:00\r\n2026-10-05,00:00,2026-10-05 00:00\r\n',
    );
  });

  it('writes a list column as the one text the screen joins', () => {
    const columns: TabularColumn[] = [{ key: 'branches', header: 'Branches', type: 'list' }];
    expect(csv(TabularWriter.toCsv(columns, [{ branches: 'B1, B3' }]))).toContain('"B1, B3"\r\n');
  });

  it('writes the header row alone for no rows', () => {
    expect(csv(TabularWriter.toCsv(NOTE_AMOUNT, []))).toBe('﻿Note,Amount\r\n');
  });

  it('Scenario: Four hostile names — prefixed; the negative number stays a number', () => {
    const names = ['=1+1', '+959', '-2', '@Ma Su'];
    const file = TabularWriter.toCsv(
      NOTE_AMOUNT,
      names.map((note) => ({ note, amount: -3000 })),
    );
    expect(csv(file)).toBe(
      "﻿Note,Amount\r\n'=1+1,-3000\r\n'+959,-3000\r\n'-2,-3000\r\n'@Ma Su,-3000\r\n",
    );
  });

  it('prefixes a TAB or CR first character, then quotes a cell that holds a CR', () => {
    const file = TabularWriter.toCsv(NOTE_AMOUNT, [
      { note: '\tx', amount: 1 },
      { note: '\rx', amount: 2 },
    ]);
    expect(csv(file)).toBe('﻿Note,Amount\r\n\'\tx,1\r\n"\'\rx",2\r\n');
  });

  it('Scenario: A name that only looks similar is unchanged', () => {
    expect(
      csv(TabularWriter.toCsv(NOTE_AMOUNT, [{ note: 'Ma Su = Ko Phyo', amount: 1 }])),
    ).toContain('Ma Su = Ko Phyo,1');
  });

  it('leaves the text alone when the guard is turned off', () => {
    const file = TabularWriter.toCsv(NOTE_AMOUNT, [{ note: '=1+1', amount: 1 }], {
      textGuard: false,
    });
    expect(csv(file)).toContain('=1+1,1');
  });

  it('never prefixes a money cell, a date or a header', () => {
    const columns: TabularColumn[] = [{ key: 'v', header: '-Total', type: 'money' }];
    expect(csv(TabularWriter.toCsv(columns, [{ v: -1 }]))).toBe('﻿-Total\r\n-1\r\n');
  });
});
