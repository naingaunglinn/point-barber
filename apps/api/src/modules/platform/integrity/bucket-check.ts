import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../common/database/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { REPORT_ID_CAP } from './reference-targets.js';

// The bucket check of `integrity.check_weekly` (add-jobs-panel design D7 · ADR-014 · reading 13): a HEAD
// of the object of every live attachment row, and a listing of `att/` for objects whose attachment id has
// no row. `StorageService.head` answers null only for "not found"; anything else (a timeout, a 5xx) throws,
// so a bucket outage is an error of the job and never a finding. Report only: nothing is changed.

/** HEAD calls in flight at once (design D7). */
export const HEAD_CONCURRENCY = 4;
/** Attachment rows read per page (ids and keys only). */
const ID_PAGE = 5_000;
export const OBJECT_PREFIX = 'att/';

export interface BucketReport {
  readonly object_missing: number;
  readonly objects_without_row: number;
  readonly findings: Record<string, string[]>;
}

@Injectable()
export class BucketCheck {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async run(): Promise<BucketReport> {
    const known = new Set<string>();
    const missing: string[] = [];
    let after: string | null = null;
    for (;;) {
      const page: { id: string; storage_key: string; deleted_at: Date | null }[] =
        await this.prisma.attachments.findMany({
          where: after === null ? {} : { id: { gt: after } },
          orderBy: { id: 'asc' },
          take: ID_PAGE,
          select: { id: true, storage_key: true, deleted_at: true },
        });
      if (page.length === 0) break;
      for (const row of page) known.add(row.id);
      missing.push(...(await this.missingIn(page.filter((row) => row.deleted_at === null))));
      after = page[page.length - 1]?.id ?? null;
      if (page.length < ID_PAGE) break;
    }
    // `att/<yyyy>/<mm>/<attachment_id>/<file>`: the variants of a stored file share its id segment.
    const orphans = new Set<string>();
    for await (const key of this.storage.list(OBJECT_PREFIX)) {
      const id = key.split('/')[3];
      if (id !== undefined && !known.has(id)) orphans.add(id);
    }
    const findings: Record<string, string[]> = {};
    if (missing.length > 0)
      findings['attachments.object_missing'] = missing.slice(0, REPORT_ID_CAP);
    if (orphans.size > 0)
      findings['objects_without_row'] = [...orphans].sort().slice(0, REPORT_ID_CAP);
    return { object_missing: missing.length, objects_without_row: orphans.size, findings };
  }

  /** The ids whose object is gone, HEAD with `HEAD_CONCURRENCY` in flight; the first error ends the check. */
  private async missingIn(rows: readonly { id: string; storage_key: string }[]): Promise<string[]> {
    const missing: string[] = [];
    let next = 0;
    const worker = async (): Promise<void> => {
      for (;;) {
        const row = rows[next++];
        if (row === undefined) return;
        if ((await this.storage.head(row.storage_key)) === null) missing.push(row.id);
      }
    };
    await Promise.all(Array.from({ length: Math.min(HEAD_CONCURRENCY, rows.length) }, worker));
    return missing.sort();
  }
}
