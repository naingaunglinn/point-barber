import { Inject, Injectable } from '@nestjs/common';
import { EXPORT_FILE_RETENTION_HOURS, PURGE_BATCH } from '@point/shared';
import type { Logger } from 'pino';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { AttachmentsRepository } from '../repositories/attachments.repository.js';
import { ExportsRepository } from '../repositories/exports.repository.js';
import { StorageService } from '../storage/storage.service.js';

export const EXPORTS_PURGE = 'exports.purge';

const HOUR_MS = 3_600_000;

export interface ExportsPurgeResult {
  readonly soft_deleted: number;
  readonly objects_deleted: number;
  readonly rows_deleted: number;
}

// The hourly `exports.purge` (add-jobs-panel design D5 · P8-RULE-08 · D-DAT-02 · ADR-002): export files
// older than 24 hours (strictly: `uploaded_at < now − 24 h`) are soft-deleted as the system and their
// objects removed. Only `entity_type = 'exports'` is touched. Idempotent: a second run finds nothing to
// soft-delete and deletes already-missing objects, which is a no-op. A failed object delete is collected
// and the job throws after the loop, so pg-boss retries; the row keeps its first `deleted_at`, and the
// retry finds it again while it is less than 24 hours old (anything older is left to uploads.purge, D5).
@Injectable()
export class ExportsPurge {
  constructor(
    private readonly attachments: AttachmentsRepository,
    private readonly storage: StorageService,
    private readonly runner: TransactionRunner,
    private readonly exportRows: ExportsRepository,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async run(now: Date): Promise<ExportsPurgeResult> {
    const window = EXPORT_FILE_RETENTION_HOURS * HOUR_MS;
    const softDeleted = await this.attachments.softDeleteExportsBefore(
      new Date(now.getTime() - window),
      now,
    );
    const since = new Date(now.getTime() - window);
    let objectsDeleted = 0;
    const failed: string[] = [];
    let after: string | null = null;
    for (;;) {
      const page = await this.attachments.systemDeletedExportKeys(since, after, PURGE_BATCH);
      if (page.length === 0) break;
      const results = await Promise.allSettled(
        page.map((row) => this.storage.delete(row.storage_key)),
      );
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') objectsDeleted += 1;
        else failed.push(page[index]?.id ?? '');
      });
      after = page[page.length - 1]?.id ?? null;
      if (page.length < PURGE_BATCH) break;
    }
    // Step 3 (add-data-export task 3.8 · EX9 = B): the `exports` rows go after their files, so the filter does
    // too. Also when an object delete failed: the retry finds that object through its soft-deleted row.
    const rowsDeleted = await this.runner.run((tx) =>
      this.exportRows.deleteExpired(tx, new Date(now.getTime() - window)),
    );
    this.log.info(
      {
        job: EXPORTS_PURGE,
        soft_deleted: softDeleted,
        objects_deleted: objectsDeleted,
        rows_deleted: rowsDeleted,
      },
      'exports.purge done',
    );
    if (failed.length > 0) {
      // Ids only (CG-OBS-03); the error text of the bucket is not logged with a key.
      throw new Error(
        `exports.purge: ${failed.length} object delete(s) failed (${failed.slice(0, 20).join(', ')})`,
      );
    }
    return {
      soft_deleted: softDeleted,
      objects_deleted: objectsDeleted,
      rows_deleted: rowsDeleted,
    };
  }
}
