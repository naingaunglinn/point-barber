import { Controller, Get, HttpCode, Patch, Post, Res } from '@nestjs/common';
import {
  type BackupRunFinishBody,
  type BackupRunStartBody,
  type BackupRunView,
  backupRunFinishSchema,
  backupRunStartSchema,
} from '@point/shared';
import type { Response } from 'express';
import { z } from 'zod';

import { Internal } from '../../../common/access/declarations.js';
import { ZBody, ZParam } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../audit/audited.js';
import { BackupReports } from './backup-reports.js';

const idParam = z.object({ id: z.uuid() });

// P8.INT.01 – 03 — the operator surface of the backups (ADR-009 · API-SHAPE-02): `X-Internal-Key` equal to
// `INTERNAL_OPS_KEY`, no session, no maintenance gate. Caddy answers 404 to the path from outside.
@Controller('v1/internal/backup-runs')
export class InternalBackupController {
  constructor(private readonly reports: BackupReports) {}

  /** P8.INT.01 — 201 for a new run, 200 with the stored run for a repeat of the same id. */
  @Post()
  @Internal()
  @Audited({ actions: ['backup.run_report'] })
  async start(
    @ZBody(backupRunStartSchema) body: BackupRunStartBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BackupRunView> {
    const { run, created } = await this.reports.start(body);
    res.status(created ? 201 : 200);
    return run;
  }

  /** P8.INT.02 */
  @Patch(':id')
  @Internal()
  @HttpCode(200)
  @Audited({ actions: ['backup.run_report'] })
  finish(
    @ZParam(idParam) params: { id: string },
    @ZBody(backupRunFinishSchema) body: BackupRunFinishBody,
  ): Promise<BackupRunView> {
    return this.reports.finish(params.id, body);
  }

  /** P8.INT.03 */
  @Get(':id')
  @Internal()
  get(@ZParam(idParam) params: { id: string }): Promise<BackupRunView> {
    return this.reports.get(params.id);
  }
}
