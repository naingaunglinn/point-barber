import { Inject, Injectable } from '@nestjs/common';
import { PURGE_BATCH, PURGE_WINDOW_DAYS, STAGING_HOURS } from '@point/shared';
import type { Logger } from 'pino';

import { LOGGER } from '../../../common/logging/logger.js';
import { AttachmentsRepository } from '../repositories/attachments.repository.js';
import { StorageService } from '../storage/storage.service.js';
import { objectKey } from './variant-object.js';

export const UPLOADS_PURGE = 'uploads.purge';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface UploadsPurgeResult {
  readonly soft_deleted: number;
  readonly objects_deleted: number;
}

/** The four keys a row can have in the bucket: the original and the three WebP widths (a missing one is no error). */
const keysOf = (storageKey: string): string[] => [
  storageKey,
  objectKey({ storage_key: storageKey }, 'w400'),
  objectKey({ storage_key: storageKey }, 'w800'),
  objectKey({ storage_key: storageKey }, 'w1600'),
];

// The hourly `uploads.purge` (add-attachments-upload design D11 · P8-RULE-03 purge · P8-RULE-18 · ADR-002 ·
// ADR-014 decision 5). Step 1: one statement soft-deletes every staging row (`entity_type = 'uploads'`, not
// deleted) uploaded more than 24 hours before the run, as the system (`deleted_by_user_id` NULL) — `link`
// accepts only rows younger than that, so the two never race for a row, and a linked row is never staging.
// Step 2: the objects of every row soft-deleted within the last 30 days (the bucket keeps a non-current version
// that long), in batches of `PURGE_BATCH`; a missing object is not an error, a failing one is collected and the
// run throws after the loop so pg-boss retries, and the rest of the batch is still deleted. A row whose
// `deleted_at` the recovery runbook cleared is not selected. Idempotent; no audit row (a system job).
@Injectable()
export class UploadsPurge {
  constructor(
    private readonly attachments: AttachmentsRepository,
    private readonly storage: StorageService,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async run(now: Date): Promise<UploadsPurgeResult> {
    const softDeleted = await this.attachments.softDeleteStagingBefore(
      new Date(now.getTime() - STAGING_HOURS * HOUR_MS),
      now,
    );
    const since = new Date(now.getTime() - PURGE_WINDOW_DAYS * DAY_MS);
    let objectsDeleted = 0;
    const failed: string[] = [];
    let after: string | null = null;
    for (;;) {
      const page = await this.attachments.deletedSince(since, after, PURGE_BATCH);
      if (page.length === 0) break;
      for (const row of page) {
        const results = await Promise.allSettled(
          keysOf(row.storage_key).map((key) => this.storage.delete(key)),
        );
        if (results.some((result) => result.status === 'rejected')) failed.push(row.id);
        else objectsDeleted += 1;
      }
      after = page[page.length - 1]?.id ?? null;
      if (page.length < PURGE_BATCH) break;
    }
    this.log.info(
      { job: UPLOADS_PURGE, soft_deleted: softDeleted, objects_deleted: objectsDeleted },
      'uploads.purge done',
    );
    if (failed.length > 0) {
      // Ids only (CG-OBS-03); the bucket's error text is not logged with a key.
      throw new Error(
        `uploads.purge: ${failed.length} row(s) kept an object (${failed.slice(0, 20).join(', ')})`,
      );
    }
    return { soft_deleted: softDeleted, objects_deleted: objectsDeleted };
  }
}
