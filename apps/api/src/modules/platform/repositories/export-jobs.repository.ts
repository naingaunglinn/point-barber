import { Injectable } from '@nestjs/common';
import { EXPORT_LIST_MAX } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { type ExportRow, ExportsRepository } from './exports.repository.js';

// The reads of *My exports* (add-data-export task 3.4 · design D6): `exports` joined to its job in `pgboss.job`
// (the shared id) and to its live attachment. The one clock is in the `WHERE`, before the limit: live while
// now <= (the file's `uploaded_at`, else `created_at`) + 24 h.

export interface ExportFileInfo {
  readonly file_name: string;
  readonly size_bytes: number;
  readonly uploaded_at: Date;
  readonly storage_key: string;
}

/** One export as the reads see it: its row, its job's state and output, its live file. */
export interface ExportJobItem {
  readonly row: ExportRow;
  /** The pg-boss state, or null without a job. */
  readonly job_state: string | null;
  readonly job_output: Readonly<Record<string, unknown>> | null;
  readonly file: ExportFileInfo | null;
}

interface JoinedRow {
  id: string;
  job_state: string | null;
  job_output: unknown;
  file_name: string | null;
  size_bytes: number | null;
  uploaded_at: Date | null;
  storage_key: string | null;
}

const HOUR_MS = 3_600_000;

/** The joins both reads share: `exports` e, the job j, the live file a. */
const JOINED = Prisma.sql`
  FROM exports e
  LEFT JOIN pgboss.job j ON j.name = 'export.run' AND j.id = e.id
  LEFT JOIN LATERAL (
    SELECT file_name, size_bytes::int AS size_bytes, uploaded_at, storage_key
    FROM attachments
    WHERE entity_type = 'exports' AND entity_id = e.id AND deleted_at IS NULL
    ORDER BY uploaded_at DESC, id DESC
    LIMIT 1
  ) a ON TRUE`;

const SELECT = Prisma.sql`SELECT e.id, j.state::text AS job_state, j.output AS job_output,
  a.file_name, a.size_bytes, a.uploaded_at, a.storage_key`;

@Injectable()
export class ExportJobsRepository {
  constructor(private readonly exports: ExportsRepository) {}

  /** The caller's own live exports at `now`, newest first, at most `EXPORT_LIST_MAX`. */
  async recent(tx: Tx, userId: string, now: Date): Promise<ExportJobItem[]> {
    const since = new Date(now.getTime() - 24 * HOUR_MS);
    // now <= COALESCE(uploaded_at, created_at) + 24 h  <=>  COALESCE(...) >= now - 24 h
    const joined = await tx.$queryRaw<JoinedRow[]>`
      ${SELECT} ${JOINED}
      WHERE e.requested_by_user_id = ${userId}::uuid
        AND COALESCE(a.uploaded_at, e.created_at) >= ${since}
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT ${EXPORT_LIST_MAX}`;
    return this.items(tx, joined);
  }

  /** The caller's own export `id`, no clock applied (the service decides), or null. */
  async byId(tx: Tx, id: string, userId: string): Promise<ExportJobItem | null> {
    const joined = await tx.$queryRaw<JoinedRow[]>`
      ${SELECT} ${JOINED}
      WHERE e.id = ${id}::uuid AND e.requested_by_user_id = ${userId}::uuid
      LIMIT 1`;
    return (await this.items(tx, joined))[0] ?? null;
  }

  /** The `exports` rows of the joined ids in one query (CG-DB-09). */
  private async items(tx: Tx, joined: readonly JoinedRow[]): Promise<ExportJobItem[]> {
    const rows = new Map(
      (
        await this.exports.findByIds(
          tx,
          joined.map((part) => part.id),
        )
      ).map((row) => [row.id, row]),
    );
    return joined.flatMap((part) => {
      const row = rows.get(part.id);
      if (row === undefined) return [];
      const file =
        part.file_name === null ||
        part.size_bytes === null ||
        part.uploaded_at === null ||
        part.storage_key === null
          ? null
          : {
              file_name: part.file_name,
              size_bytes: part.size_bytes,
              uploaded_at: part.uploaded_at,
              storage_key: part.storage_key,
            };
      const output = part.job_output;
      return [
        {
          row,
          job_state: part.job_state,
          job_output:
            output !== null && typeof output === 'object'
              ? (output as Record<string, unknown>)
              : null,
          file,
        },
      ];
    });
  }
}
