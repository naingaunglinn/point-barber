import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  type BackupCancelBody,
  type BackupListPage,
  type BackupListQuery,
  type BackupRunView,
  type RestoreAuthorizeBody,
  ErrorCode,
  backupCancelSchema,
  backupListQuerySchema,
  restoreAuthorizeSchema,
} from '@point/shared';
import { z } from 'zod';

import { Can, CanView } from '../../../common/access/declarations.js';
import { OpenDuringMaintenance } from '../../../common/access/open-during-maintenance.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { ZParam, ZQuery, ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../audit/audited.js';
import { BackupRuns } from './backup-runs.js';
import { RestoreCommands, type RestoreAuthorized } from './restore-commands.js';

const idParam = z.object({ id: z.uuid() });

/**
 * A blank `reason` is 400 `reason_required`, not `validation` (P8-RULE-10 · P8.BAK.03 / 04), and is judged
 * before the other members: the source is not read. Any other failure is the schema's 400 `validation`.
 */
class ReasonFirstPipe extends ZodValidationPipe<z.ZodType> {
  override transform(value: unknown): unknown {
    const reason = (value as { reason?: unknown } | null)?.reason;
    if (typeof reason === 'string' && reason.trim() === '') {
      throw new ProblemException(ErrorCode.REASON_REQUIRED, 400, {
        errors: [{ field: 'reason', code: ErrorCode.REASON_REQUIRED }],
      });
    }
    return super.transform(value);
  }
}
const ZReasonBody = (schema: z.ZodType): ParameterDecorator => Body(new ReasonFirstPipe(schema));

// P8.BAK.01 – 04 — the backup routes (add-backup-restore design D2). The reads: `@CanView('backup')` lets a
// holder of `backup.view` or `backup.restore` in at any scope and answers 403 `forbidden` (`context.required`
// `backup.view`) to everyone else; the company-scope rule is the service's first line. Authorise and cancel:
// `@Can('backup.restore', { level: 'company' })`. All four stay open during maintenance to a company-scope
// `backup.restore` holder (API-AUTH-06 · P8-RULE-10), so whoever authorised a restore can watch and cancel it.
@Controller('v1/backups')
export class BackupsController {
  constructor(
    private readonly runs: BackupRuns,
    private readonly restores: RestoreCommands,
  ) {}

  @Get()
  @CanView('backup')
  @OpenDuringMaintenance('backup.restore')
  list(@ZQuery(backupListQuerySchema) query: BackupListQuery): Promise<BackupListPage> {
    return this.runs.list(query);
  }

  @Get(':id')
  @CanView('backup')
  @OpenDuringMaintenance('backup.restore')
  get(@ZParam(idParam) params: { id: string }): Promise<BackupRunView> {
    return this.runs.get(params.id);
  }

  /** P8.BAK.03 — 202 `{ restore_run, source_run, runbook }`. */
  @Post(':id/restore')
  @HttpCode(202)
  @Can('backup.restore', { level: 'company' })
  @OpenDuringMaintenance('backup.restore')
  @Audited({ actions: ['backup.restore_authorize', 'system.maintenance'] })
  restore(
    @ZParam(idParam) params: { id: string },
    @ZReasonBody(restoreAuthorizeSchema) body: RestoreAuthorizeBody,
  ): Promise<RestoreAuthorized> {
    return this.restores.authorize(params.id, body);
  }

  /** P8.BAK.04 */
  @Post(':id/cancel')
  @HttpCode(200)
  @Can('backup.restore', { level: 'company' })
  @OpenDuringMaintenance('backup.restore')
  @Audited({ actions: ['backup.restore_cancel'] })
  cancel(
    @ZParam(idParam) params: { id: string },
    @ZReasonBody(backupCancelSchema) body: BackupCancelBody,
  ): Promise<BackupRunView> {
    return this.restores.cancel(params.id, body);
  }
}
