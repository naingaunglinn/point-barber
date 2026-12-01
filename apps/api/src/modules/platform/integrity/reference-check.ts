import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../common/database/prisma.service.js';

// The reference check of `integrity.check_weekly` (add-jobs-panel design D7 · system design §3.1 (d) ·
// JP8): three tables hold a polymorphic `entity_type` + `entity_id` with no foreign key. For each type the
// map names, one anti-join counts the rows whose target row is missing. Report only: it writes nothing.

/** At most this many ids per count in the report (design D7). */
export const REPORT_ID_CAP = 20;
/** The anti-join of `audit_events` is the heaviest query; a timeout throws and the retry policy applies. */
const STATEMENT_TIMEOUT = '10min';
const TRANSACTION_TIMEOUT_MS = 11 * 60_000;

export const REFERENCE_SOURCES = [
  { table: 'attachments', liveOnly: true },
  { table: 'audit_events', liveOnly: false },
  { table: 'notifications', liveOnly: false },
] as const;
export type ReferenceSource = (typeof REFERENCE_SOURCES)[number]['table'];

export interface ReferenceCounts {
  checked: number;
  dangling: number;
  /** Rows with an `entity_id` whose type is not in the map — never a finding (JP8). */
  unchecked: number;
}

export interface ReferenceReport {
  readonly counts: Record<ReferenceSource, ReferenceCounts>;
  readonly findings: Record<string, string[]>;
}

/**
 * entity_type → table, from the tables that have a uuid `id` plus the two table-less types `site`
 * (companies) and `uploads` (users); `exports` is a file kind, never a table, so it is unchecked.
 */
export function referenceTargets(tablesWithId: readonly string[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>(
    tablesWithId.filter((table) => table !== 'exports').map((table) => [table, table]),
  );
  map.set('site', 'companies');
  map.set('uploads', 'users');
  return map;
}

/** The table a row of `source` with `entityType` points to; none when the type is unchecked. */
export function targetOf(
  targets: ReadonlyMap<string, string>,
  source: ReferenceSource,
  entityType: string,
): string | undefined {
  // Notifications are hard-deleted by the purge (D-DAT-05 exception): a pointer to one is not followed.
  if (source !== 'attachments' && entityType === 'notifications') return undefined;
  return targets.get(entityType);
}

// A table name reaches SQL only from the fixed sets above and the catalogue read below, as a quoted
// identifier (never from a row's entity_type); the entity type itself is a bound parameter.
const identifier = (table: string) => Prisma.raw(`"${table.replaceAll('"', '')}"`);

@Injectable()
export class ReferenceCheck {
  constructor(private readonly prisma: PrismaService) {}

  /** One REPEATABLE READ, READ ONLY transaction, so a row written during the run splits no two counts. */
  run(): Promise<ReferenceReport> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL transaction_read_only = on`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '10min'`;
        const tables = await tx.$queryRaw<{ name: string }[]>`
          SELECT c.relname AS name FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          JOIN pg_attribute a ON a.attrelid = c.oid
          WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND a.attname = 'id'
            AND a.atttypid = 'uuid'::regtype AND NOT a.attisdropped`;
        const targets = referenceTargets(tables.map((row) => row.name));
        const counts = {} as Record<ReferenceSource, ReferenceCounts>;
        const findings: Record<string, string[]> = {};
        for (const source of REFERENCE_SOURCES) {
          counts[source.table] = await this.checkSource(tx, source, targets, findings);
        }
        return { counts, findings };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: TRANSACTION_TIMEOUT_MS,
      },
    );
  }

  private async checkSource(
    tx: Prisma.TransactionClient,
    source: (typeof REFERENCE_SOURCES)[number],
    targets: ReadonlyMap<string, string>,
    findings: Record<string, string[]>,
  ): Promise<ReferenceCounts> {
    const from = identifier(source.table);
    const live = source.liveOnly ? Prisma.sql`AND s.deleted_at IS NULL` : Prisma.empty;
    const types = await tx.$queryRaw<{ entity_type: string; n: bigint }[]>(Prisma.sql`
      SELECT s.entity_type, count(*) AS n FROM ${from} s
      WHERE s.entity_id IS NOT NULL ${live} GROUP BY s.entity_type`);
    const result: ReferenceCounts = { checked: 0, dangling: 0, unchecked: 0 };
    const ids: string[] = [];
    for (const { entity_type: type, n } of types) {
      const target = targetOf(targets, source.table, type);
      if (target === undefined) {
        result.unchecked += Number(n);
        continue;
      }
      const [row] = await tx.$queryRaw<
        { checked: bigint; dangling: bigint; ids: string[] | null }[]
      >(
        Prisma.sql`
          SELECT count(*) AS checked, count(*) FILTER (WHERE t.id IS NULL) AS dangling,
                 (array_agg(s.id::text ORDER BY s.id) FILTER (WHERE t.id IS NULL))[1:${Prisma.raw(String(REPORT_ID_CAP))}] AS ids
          FROM ${from} s LEFT JOIN ${identifier(target)} t ON t.id = s.entity_id
          WHERE s.entity_type = ${type} AND s.entity_id IS NOT NULL ${live}`,
      );
      result.checked += Number(row?.checked ?? 0);
      result.dangling += Number(row?.dangling ?? 0);
      ids.push(...(row?.ids ?? []));
    }
    if (result.dangling > 0) findings[`${source.table}.dangling`] = ids.slice(0, REPORT_ID_CAP);
    return result;
  }
}
