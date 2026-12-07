import { Controller, Get } from '@nestjs/common';
import { type CommissionPreviewQuery, commissionPreviewQuerySchema } from '@point/shared';

import { CanView } from '../../../common/access/declarations.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { CommissionPreview, type CommissionPreviewResult } from './commission-preview.js';

// P5.CMS.01 (API Part 5 §4 · add-commission-plans design D4): `commission.view` or any other code of the module
// (view-plus), company scope only like every commission read (P5-RULE-01 · API-PERM-03). One read-only
// snapshot — `REPEATABLE READ READ ONLY` with the 15 s statement timeout (ADR-015 · CG-DB-06) — and nothing is
// stored, so there is no audit row. A `month` outside `YYYY-MM` is 400 `validation` from the query schema.
@Controller('v1/commission')
export class CommissionPreviewController {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly preview: CommissionPreview,
  ) {}

  @Get('preview')
  @CanView('commission', { level: 'private' })
  forMonth(
    @ZQuery(commissionPreviewQuerySchema) query: CommissionPreviewQuery,
  ): Promise<CommissionPreviewResult> {
    return this.runner.snapshot((tx) => this.preview.forMonth(tx, query));
  }
}
