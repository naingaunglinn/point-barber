import { Controller, Get } from '@nestjs/common';
import { type BackupListPage, type BackupListQuery, type BackupRunView } from '@point/shared';
import { backupListQuerySchema } from '@point/shared';
import { z } from 'zod';

import { CanView } from '../../../common/access/declarations.js';
import { ZParam, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { BackupRuns } from './backup-runs.js';

const idParam = z.object({ id: z.uuid() });

// P8.BAK.01 / 02 — the backup reads (add-backup-restore design D2). `@CanView('backup')` lets a holder of
// `backup.view` or `backup.restore` in at any scope and answers 403 `forbidden` (`context.required`
// `backup.view`) to everyone else; the company-scope rule of the reads is the service's first line. The
// authorise and cancel routes (P8.BAK.03 / 04) come with part A3.
@Controller('v1/backups')
export class BackupsController {
  constructor(private readonly runs: BackupRuns) {}

  @Get()
  @CanView('backup')
  list(@ZQuery(backupListQuerySchema) query: BackupListQuery): Promise<BackupListPage> {
    return this.runs.list(query);
  }

  @Get(':id')
  @CanView('backup')
  get(@ZParam(idParam) params: { id: string }): Promise<BackupRunView> {
    return this.runs.get(params.id);
  }
}
