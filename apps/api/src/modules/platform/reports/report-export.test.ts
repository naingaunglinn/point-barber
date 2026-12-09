import {
  BookingCancelActor,
  BookingChannel,
  BookingStatus,
  EXPORT_PAGE_ROWS,
  ExportKind,
  LocationType,
  MovementType,
  type ReportColumn,
  type ReportCommonQuery,
  reportCommonQuerySchema,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { Scope } from '../../../common/access/grant-set.js';
import type { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { SettingsReader } from '../settings/settings-reader.js';
import { type ReportExportDetail, ReportExports } from './report-export.js';
import {
  REPORT_CODE_GROUPS,
  type ReportCodeGroup,
  codeLabel,
  exportLabel,
} from './report-export-labels.js';
import type { ReportRegistry } from './report-registry.js';
import type { ReportScope } from './report-scope.js';

// add-reports-operations task 9.1 — the cells and headers of a report export (design D8 · P8-RULE-08) and the
// paging of its source. Fakes for the registry, scope, settings and database; the 9.2 cases on a real database are
// in test/reports-operations-export.int.test.ts.

const column = (key: string, type: ReportColumn['type']): ReportColumn => ({
  key,
  type,
  label_key: `report.stock.${key}`,
});
const COLUMNS = [
  column('occurred_at', 'datetime'),
  column('branch', 'branch'),
  column('product', 'string'),
  column('movement_type', 'count'),
  column('quantity', 'quantity'),
  column('reason', 'string'),
];
const SCOPE: Scope = { all: false, branchIds: new Set(['b3']) };

interface Seen {
  scopes: (readonly string[] | undefined)[];
  limits: unknown[];
  statements: number;
}

function exportsOf(seen: Seen): ReportExports {
  const registry = {
    get: () => ({
      meta: { monthly: false, defaultPreset: 'today', futureDays: undefined },
    }),
  } as unknown as ReportRegistry;
  const scopes = {
    within: async (_scope: Scope, requested: readonly string[] | undefined) => {
      seen.scopes.push(requested);
      return { level: 'branches' as const, branch_ids: ['b3'] };
    },
  } as unknown as ReportScope;
  const clock = { now: () => new Date('2026-10-05T11:30:00Z') } as unknown as Clock;
  return new ReportExports(registry, scopes, {} as SettingsReader, clock);
}

const table = (extra: Partial<ReportExportDetail<ReportCommonQuery>> = {}) =>
  ({
    detail: 'movements',
    columns: COLUMNS,
    codes: { movement_type: 'movement_type' },
    spec: () => ({
      key: 'movements',
      columns: COLUMNS,
      source: Prisma.sql`SELECT 1`,
      sorts: { occurred_at: { column: 'occurred_at', type: 'timestamptz' } },
      allowed: ['-occurred_at', 'occurred_at'],
    }),
    ...extra,
  }) satisfies ReportExportDetail<ReportCommonQuery>;

const sourceOf = (seen: Seen, detail = table()) =>
  exportsOf(seen).source({
    key: 'stock',
    module: 'report_stock',
    code: 'report_stock.view',
    schema: reportCommonQuerySchema,
    table: detail,
  });

/** A database that answers the statements of `ReportTables.rows` and `count` in turn. */
function dbOf(seen: Seen, pages: Record<string, unknown>[][], total = 0): Tx {
  let page = 0;
  return {
    $queryRaw: async (strings: TemplateStringsArray) => {
      seen.statements += 1;
      if (strings.join('?').includes('count(*)')) return [{ n: BigInt(total) }];
      return pages[page++] ?? [];
    },
  } as unknown as Tx;
}

const fresh = (): Seen => ({ scopes: [], limits: [], statements: 0 });
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `0199a3f2-7c1e-7b3a-9d4e-${String(n).padStart(12, '0')}`,
  __sort: '2026-10-05 10:00:00+00',
  __id: `0199a3f2-7c1e-7b3a-9d4e-${String(n).padStart(12, '0')}`,
  occurred_at: '2026-10-05T04:00:00.000Z',
  branch: { id: 'b3', name_mm: 'B၃', name_en: 'B3' },
  product: { id: 'p', name_mm: null, name_en: 'Shampoo' },
  movement_type: MovementType.TRANSFER_OUT,
  quantity: -2,
  reason: null,
  ...extra,
});

describe('add-reports-operations · reports-dashboards · Reports ⑦ – ⑩ export their detail table · words', () => {
  it('names the source as a report of the module and its view code, kind 1', () => {
    const source = sourceOf(fresh());
    expect([source.kind, source.key, source.module, source.code]).toStrictEqual([
      ExportKind.REPORT,
      'stock',
      'report_stock',
      'report_stock.view',
    ]);
  });

  it('writes the header of a column as its label in the language of the file, coded columns as text', () => {
    const source = sourceOf(fresh());
    expect(source.columns(2).map((c) => [c.key, c.header, c.type])).toStrictEqual([
      ['occurred_at', 'Time', 'datetime'],
      ['branch', 'Branch', 'text'],
      ['product', 'Product', 'text'],
      ['movement_type', 'Movement', 'text'],
      ['quantity', 'Quantity', 'number'],
      ['reason', 'Reason', 'text'],
    ]);
    expect(source.columns(1)[0]?.header).not.toBe('Time');
    expect(source.columns(1)[0]?.header).toBe(exportLabel(1, 'report.stock.occurred_at'));
  });

  it('fails loudly for a label a language lacks and for a column type that has no cell yet', () => {
    expect(() => exportLabel(2, 'report.stock.nothing')).toThrow(/no text at/);
    const boolean = table({ columns: [column('in_transit', 'boolean')], codes: {} });
    expect(() => sourceOf(fresh(), boolean).columns(2)).toThrow(/no cell yet/);
  });

  it('has a word, in both languages, for every code of every group', () => {
    for (const language of [1, 2] as const) {
      for (const [group, entry] of Object.entries(REPORT_CODE_GROUPS)) {
        for (const code of Object.values(entry.values as Record<string, number>)) {
          const word = codeLabel(language, group as ReportCodeGroup, code);
          expect(word, `${group} ${code} ${language}`).not.toMatch(/^\d+$/);
        }
      }
    }
    expect(codeLabel(2, 'booking_status', BookingStatus.BOOKED)).toBe('Booked');
    expect(codeLabel(2, 'channel', BookingChannel.STAFF)).toBe('By staff');
    expect(codeLabel(2, 'location_type', LocationType.HOME)).toBe('At home');
    expect(codeLabel(2, 'cancel_actor', BookingCancelActor.SYSTEM)).toBe('By the timer');
    expect(codeLabel(2, 'booking_status', 99)).toBe('99');
  });
});

describe('add-reports-operations · reports-dashboards · Reports ⑦ – ⑩ export their detail table · pages', () => {
  const read = async (seen: Seen, pages: Record<string, unknown>[][], language: 1 | 2 = 2) => {
    const source = sourceOf(seen);
    const query = source.parseQuery({
      from: '2026-10-01',
      to: '2026-10-05',
      branch_id: [],
      limit: 3,
    });
    const out: Record<string, unknown>[][] = [];
    for await (const page of source.pages(dbOf(seen, pages), query, SCOPE, language))
      out.push(page);
    return out;
  };

  it('turns names, codes and dates into cells of the language, a missing name into the other language', async () => {
    const [page] = await read(fresh(), [[row(1), row(2, { branch: null, quantity: 5 })]]);
    expect(page?.[0]).toStrictEqual({
      occurred_at: '2026-10-05T04:00:00.000Z',
      branch: 'B3',
      product: 'Shampoo',
      movement_type: 'Transfer out',
      quantity: -2,
      reason: null,
    });
    expect(page?.[1]).toMatchObject({ branch: null, quantity: 5 });
    const [my] = await read(fresh(), [[row(1)]], 1);
    expect(my?.[0]).toMatchObject({ branch: 'B၃', product: 'Shampoo' });
    expect(my?.[0]?.movement_type).toBe(codeLabel(1, 'movement_type', MovementType.TRANSFER_OUT));
  });

  it('carries no member that is not a column, and never an id', async () => {
    const [page] = await read(fresh(), [[row(1, { customer_phone: '09123456789' })]]);
    expect(Object.keys(page?.[0] ?? {})).toStrictEqual(COLUMNS.map((c) => c.key));
    expect(JSON.stringify(page)).not.toContain('09123456789');
  });

  it('reads the pages of EXPORT_PAGE_ROWS from one cursor to the next, ignoring the screen limit', async () => {
    const first = Array.from({ length: EXPORT_PAGE_ROWS + 1 }, (_, n) => row(n));
    const pages = await read(fresh(), [first, [row(900), row(901)]]);
    expect(pages.map((page) => page.length)).toStrictEqual([EXPORT_PAGE_ROWS, 2]);
  });

  it('answers one empty page for an empty table, and counts with one statement', async () => {
    const seen = fresh();
    expect(await read(seen, [[]])).toStrictEqual([[]]);
    const source = sourceOf(fresh());
    const query = source.parseQuery({});
    const counting = fresh();
    expect(await source.count(dbOf(counting, [], 10), query, SCOPE)).toBe(10);
    expect(counting.statements).toBe(1);
  });

  it('resolves the scope of the module with the screen branches, and a sort the table lacks is 400 at the count', async () => {
    const seen = fresh();
    const source = sourceOf(seen);
    await source.count(dbOf(seen, [], 0), source.parseQuery({ branch_id: [] }), SCOPE);
    expect(seen.scopes).toStrictEqual([[]]);
    await expect(
      source.count(dbOf(seen, [], 0), source.parseQuery({ sort: '-quantity' }), SCOPE),
    ).rejects.toMatchObject({ code: 'validation' });
  });

  it('gives the file name range only for given dates', () => {
    const source = sourceOf(fresh());
    expect(
      source.rangeOf(source.parseQuery({ from: '2026-10-01', to: '2026-10-05' })),
    ).toStrictEqual({
      from: '2026-10-01',
      to: '2026-10-05',
    });
    expect(source.rangeOf(source.parseQuery({}))).toBeNull();
  });
});
