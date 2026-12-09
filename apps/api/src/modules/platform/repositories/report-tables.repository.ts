import {
  ErrorCode,
  REPORT_BREAKDOWN_MAX_ROWS,
  REPORT_PAGE_LIMIT_DEFAULT,
  REPORT_PAGE_LIMIT_MAX,
  type ReportColumn,
  type ReportTable,
} from '@point/shared';

import { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';

// ReportTables (add-reports-sales task 1.8 · design D5 · CG-DB-09 · API-DATA-08): the detail table of a report
// and its breakdowns. A page is keyset-paged on (sort column, id) — never an offset, so rows finished while a
// reader pages cannot be skipped — with `total_rows` and `totals` over the FILTERED rows, not the page. Every
// page issues three statements, whatever the data (rows, count, totals).

/** The Postgres type the sort column is cast to when the cursor is read back. */
export type SortType = 'bigint' | 'timestamptz' | 'date' | 'text';

export interface SortColumn {
  readonly column: string;
  readonly type: SortType;
}

export interface TableSpec {
  readonly key: string;
  readonly columns: readonly ReportColumn[];
  /** A SELECT of the filtered rows; each row exposes `id` (uuid) and every sort column. */
  readonly source: Prisma.Sql;
  /** The sort columns by name; a key of `allowed` is `name` ascending or `-name` descending. */
  readonly sorts: Readonly<Record<string, SortColumn>>;
  /** The sort keys a request may name, the default first (the table's date, amount and name columns). */
  readonly allowed: readonly string[];
  /** A SELECT over `rows` giving the aggregates of the filtered rows; null = the table has no totals row. */
  readonly totals?: Prisma.Sql;
}

export interface PageQuery {
  readonly sort?: string | undefined;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
}

interface CursorValue {
  readonly s: string;
  readonly v: string;
  readonly id: string;
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

const invalid = (field: string): ProblemException =>
  new ProblemException(ErrorCode.VALIDATION, 400, {
    errors: [{ field, code: 'invalid_value' }],
  });

function encodeCursor(value: CursorValue): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** What the text of a sort value must look like before it is cast back to the column type (a bad cursor is 400, never 500). */
const VALUE_SHAPE: Readonly<Record<SortType, RegExp>> = {
  bigint: /^-?\d{1,18}$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  timestamptz: /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2})?|Z)?$/,
  text: /^[\s\S]*$/,
};

function decodeCursor(cursor: string, sort: string, type: SortType): CursorValue {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'v' in parsed &&
      'id' in parsed &&
      's' in parsed &&
      typeof parsed.v === 'string' &&
      typeof parsed.id === 'string' &&
      parsed.s === sort &&
      UUID.test(parsed.id) &&
      VALUE_SHAPE[type].test(parsed.v)
    ) {
      return { s: sort, v: parsed.v, id: parsed.id };
    }
  } catch {
    // Falls through to the refusal below.
  }
  throw invalid('cursor');
}

/** A bigint of a money or count column becomes a JSON number; money is whole kyats, far below 2^53. */
function plain(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([name, value]) => [
      name,
      typeof value === 'bigint'
        ? Number(value)
        : value instanceof Date
          ? value.toISOString()
          : value,
    ]),
  );
}

export const ReportTables = {
  /** The sort the request names, checked against the table's allowlist; 400 `validation` otherwise. */
  sortOf(spec: Pick<TableSpec, 'allowed'>, requested: string | undefined): string {
    const sort = requested ?? spec.allowed[0];
    if (sort === undefined || !spec.allowed.includes(sort)) throw invalid('sort');
    return sort;
  },

  /**
   * Keyset rows of a detail table — one statement, no count and no totals. `page` is built on it; the export
   * sources read their pages with it, up to `max` rows each (an export page is larger than a screen page).
   */
  async rows(
    db: Tx,
    spec: TableSpec,
    query: PageQuery,
    max: number = REPORT_PAGE_LIMIT_MAX,
  ): Promise<{ rows: Record<string, unknown>[]; next_cursor: string | null }> {
    const sort = ReportTables.sortOf(spec, query.sort);
    const descending = sort.startsWith('-');
    const sortColumn = spec.sorts[descending ? sort.slice(1) : sort];
    if (sortColumn === undefined || !IDENTIFIER.test(sortColumn.column)) {
      throw new Error(`ReportTables: ${spec.key} has no sort column for ${sort}`);
    }
    const limit = Math.min(query.limit ?? REPORT_PAGE_LIMIT_DEFAULT, max);
    const column = Prisma.raw(`rows."${sortColumn.column}"`);
    const direction = Prisma.raw(descending ? 'DESC' : 'ASC');
    const after =
      query.cursor === undefined
        ? Prisma.sql`TRUE`
        : (() => {
            const at = decodeCursor(query.cursor, sort, sortColumn.type);
            const compare = Prisma.raw(descending ? '<' : '>');
            return Prisma.sql`(${column}, rows.id) ${compare} (${at.v}::${Prisma.raw(sortColumn.type)}, ${at.id}::uuid)`;
          })();

    const found = await db.$queryRaw<Record<string, unknown>[]>`
      WITH rows AS (${spec.source})
      SELECT rows.*, ${column}::text AS "__sort", rows.id::text AS "__id"
      FROM rows WHERE ${after}
      ORDER BY ${column} ${direction}, rows.id ${direction}
      LIMIT ${limit + 1}`;
    const page = found.slice(0, limit);
    const last = page.at(-1);
    const more = found.length > limit && last !== undefined;
    return {
      rows: page.map(({ __sort: _sort, __id: _id, ...row }) => plain(row)),
      next_cursor: more
        ? encodeCursor({ s: sort, v: String(last.__sort), id: String(last.__id) })
        : null,
    };
  },

  /** How many rows the table holds for its filters (every page and the export count this). */
  async count(db: Tx, spec: Pick<TableSpec, 'source'>): Promise<number> {
    const counted = await db.$queryRaw<{ n: bigint }[]>`
      WITH rows AS (${spec.source}) SELECT count(*)::bigint AS n FROM rows`;
    return Number(counted[0]?.n ?? 0n);
  },

  /** One page of a detail table: rows, `next_cursor`, `total_rows` and `totals` of the filtered rows. */
  async page(db: Tx, spec: TableSpec, query: PageQuery): Promise<ReportTable> {
    const found = await ReportTables.rows(db, spec, query);
    const total = await ReportTables.count(db, spec);
    const totals =
      spec.totals === undefined
        ? null
        : (
            await db.$queryRaw<Record<string, unknown>[]>`
              WITH rows AS (${spec.source}) ${spec.totals}`
          )[0];
    return {
      key: spec.key,
      columns: [...spec.columns],
      rows: found.rows,
      totals: totals === null || totals === undefined ? null : plain(totals),
      next_cursor: found.next_cursor,
      total_rows: total,
    };
  },

  /**
   * A breakdown: every row, with its totals. Breakdowns are bounded by the data (days ≤ 366, months ≤ 12,
   * branches, services …); one over REPORT_BREAKDOWN_MAX_ROWS is a bug and fails loudly, never a cut list.
   */
  breakdown(
    key: string,
    columns: readonly ReportColumn[],
    rows: readonly Record<string, unknown>[],
    totals: Record<string, unknown> | null = null,
  ): ReportTable {
    if (rows.length > REPORT_BREAKDOWN_MAX_ROWS) {
      throw new Error(
        `ReportTables: breakdown ${key} has more than ${REPORT_BREAKDOWN_MAX_ROWS} rows`,
      );
    }
    return {
      key,
      columns: [...columns],
      rows: rows.map(plain),
      totals: totals === null ? null : plain(totals),
      next_cursor: null,
      total_rows: rows.length,
    };
  },
};
