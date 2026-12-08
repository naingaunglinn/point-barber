import { Controller, Get, HttpCode, Param, Post, Res, StreamableFile } from '@nestjs/common';
import { type ExportCreate, type ExportDto, ErrorCode, exportCreateSchema } from '@point/shared';
import type { Response } from 'express';

import { Staff } from '../../../common/access/declarations.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../audit/audited.js';
import { type ExportLink, ExportJobs } from './export-jobs.js';
import { EXPORT_AUDIT_ACTION, type ExportCaller, ExportsService } from './exports.service.js';

// P8.EXP.01 `POST /v1/exports` (add-data-export design D2). The route is `@Staff()` ("any staff" in Part 8):
// the right depends on `kind` and `key`, so `ExportPolicy` decides inside the service as its first statement.
// No `Idempotency-Key` (P8-RULE-19). The three reads (P8.EXP.02 - 04) are `@Staff()` too ("self").

function caller(): ExportCaller {
  const ctx = RequestContext.current();
  if (ctx?.user_id === undefined || ctx.grants === undefined) {
    throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
  }
  return { user_id: ctx.user_id, grants: ctx.grants };
}

@Controller('v1')
export class ExportsController {
  constructor(
    private readonly exports: ExportsService,
    private readonly jobs: ExportJobs,
  ) {}

  @Post('exports')
  @Staff()
  @Audited({ actions: [EXPORT_AUDIT_ACTION] })
  @HttpCode(200)
  async create(
    @ZBody(exportCreateSchema) body: ExportCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile | ExportDto> {
    const outcome = await this.exports.create(body, caller());
    if (outcome.status === 202) {
      res.status(202);
      return outcome.export;
    }
    const { file_name, media_type, body: bytes } = outcome.file;
    return new StreamableFile(bytes, {
      type: media_type,
      disposition: `attachment; filename="${file_name}"`,
      length: bytes.length,
    });
  }

  @Get('exports')
  @Staff()
  async list(): Promise<{ items: ExportDto[] }> {
    return { items: await this.jobs.list(caller().user_id) };
  }

  @Get('exports/:id')
  @Staff()
  detail(@Param('id') id: string): Promise<ExportDto> {
    return this.jobs.get(id, caller().user_id);
  }

  @Get('exports/:id/url')
  @Staff()
  url(@Param('id') id: string): Promise<ExportLink> {
    return this.jobs.url(id, caller());
  }
}
