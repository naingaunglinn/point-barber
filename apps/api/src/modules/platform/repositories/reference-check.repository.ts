import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import {
  REFERENCE_SOURCES,
  REPORT_ID_CAP,
  type ReferenceCounts,
  targetOf,
} from '../integrity/reference-targets.js';

// The reads of the reference check of `integrity.check_weekly` (add-jobs-panel design D7 · JP8). Read only:
// a table name reaches SQL only from the fixed sets of reference-targets.ts and the catalogue below, as a
// quoted identifier (never from a row's entity_type); the entity type itself is a bound parameter.
const identifier = (table: string) => Prisma.raw(`"${table.replaceAll('"', '')}"`);

@Injectable()
export class ReferenceCheckRepository {
  /** The tables that have a uuid `id` (the Prisma models with an id), from the catalogue. */
  async tablesWithId(tx: Tx): Promise<string[]> {
    const rows = await tx.$queryRaw<{ name: string }[]>`
      SELECT c.relname AS name FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND a.attname = 'id'
        AND a.atttypid = 'uuid'::regtype AND NOT a.attisdropped`;
    return rows.map((row) => row.name);
  }

  /** Checked, dangling and unchecked rows of one source, and up to REPORT_ID_CAP ids of the dangling ones. */
  async countSource(
    tx: Tx,
    source: (typeof REFERENCE_SOURCES)[number],
    targets: ReadonlyMap<string, string>,
  ): Promise<{ counts: ReferenceCounts; ids: string[] }> {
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
    return { counts: result, ids: ids.slice(0, REPORT_ID_CAP) };
  }
}
