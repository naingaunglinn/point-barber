import { Controller, HttpCode, Post, Res, StreamableFile } from '@nestjs/common';
import { type ExportCreate, type ExportDto, ErrorCode, exportCreateSchema } from '@point/shared';
import type { Response } from 'express';

import { Staff } from '../../../common/access/declarations.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../audit/audited.js';
import { EXPORT_AUDIT_ACTION, ExportsService } from './exports.service.js';

// P8.EXP.01 `POST /v1/exports` (add-data-export design D2). The route is `@Staff()` ("any staff" in Part 8):
// the right depends on `kind` and `key`, so `ExportPolicy` decides inside the service as its first statement.
// No `Idempotency-Key` (P8-RULE-19): two identical requests make two exports.
@Controller('v1')
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  @Post('exports')
  @Staff()
  @Audited({ actions: [EXPORT_AUDIT_ACTION] })
  @HttpCode(200)
  async create(
    @ZBody(exportCreateSchema) body: ExportCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile | ExportDto> {
    const ctx = RequestContext.current();
    if (ctx?.user_id === undefined || ctx.grants === undefined) {
      throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
    }
    const outcome = await this.exports.create(body, { user_id: ctx.user_id, grants: ctx.grants });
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
}
