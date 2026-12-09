import { Injectable } from '@nestjs/common';
import { type ExportDto, ErrorCode, SIGNED_URL_SECONDS, toMmtIso } from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import {
  type ExportJobItem,
  ExportJobsRepository,
} from '../repositories/export-jobs.repository.js';
import { StorageService } from '../storage/storage.service.js';
import { exportRequestOf } from './export-files.js';
import { ExportPolicy } from './export-policy.js';
import { isLive, stateOf, toExportDto } from './export-view.js';

// *My exports* (design D6 · P8.EXP.02 - 04): the caller's own exports only; another user's, an unknown id and an
// expired export answer the same 404. The link keeps 409 for an expired export and re-checks the rights (R3 = B).

export interface ExportLink {
  readonly url: string;
  readonly expires_at: string;
}

const notFound = (): ProblemException => new ProblemException(ErrorCode.NOT_FOUND, 404);
const conflict = (): ProblemException => new ProblemException(ErrorCode.INVALID_TRANSITION, 409);

@Injectable()
export class ExportJobs {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: ExportJobsRepository,
    private readonly policy: ExportPolicy,
    private readonly storage: StorageService,
    private readonly clock: Clock,
  ) {}

  /** P8.EXP.02: the caller's live exports, newest first, at most 100. */
  async list(userId: string): Promise<ExportDto[]> {
    const now = this.clock.now();
    const items = await this.runner.snapshot((tx) => this.repository.recent(tx, userId, now));
    return items.map(toExportDto);
  }

  async get(id: string, userId: string): Promise<ExportDto> {
    const item = await this.own(id, userId);
    if (!isLive(item, this.clock.now())) throw notFound();
    return toExportDto(item);
  }

  /** P8.EXP.04: 404, then 403 (rights now), then 409 (not completed, expired, file gone), then the link. */
  async url(id: string, caller: { user_id: string; grants: GrantSet }): Promise<ExportLink> {
    const item = await this.own(id, caller.user_id);
    this.stillAllowed(item, caller.grants);
    const now = this.clock.now();
    const { file } = item;
    if (stateOf(item).status !== 'completed' || file === null || !isLive(item, now)) {
      throw conflict();
    }
    const url = await this.storage.presignGet(file.storage_key, {
      expiresInSeconds: SIGNED_URL_SECONDS,
      downloadName: file.file_name,
    });
    return { url, expires_at: toMmtIso(new Date(now.getTime() + SIGNED_URL_SECONDS * 1_000)) };
  }

  private async own(id: string, userId: string): Promise<ExportJobItem> {
    const item = isUuid(id)
      ? await this.runner.snapshot((tx) => this.repository.byId(tx, id, userId))
      : null;
    if (item === null) throw notFound();
    return item;
  }

  /** The code the export needed is still held, at any scope (R3 = B); `out_of_scope` is not asked again. */
  private stillAllowed(item: ExportJobItem, grants: GrantSet): void {
    try {
      this.policy.check(exportRequestOf(item.row), grants);
    } catch (error) {
      if (error instanceof ProblemException && error.code === ErrorCode.OUT_OF_SCOPE) return;
      throw error;
    }
  }
}
