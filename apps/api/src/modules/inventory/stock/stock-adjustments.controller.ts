import { Controller, Post } from '@nestjs/common';
import { type AdjustmentCreate, type MovementResult, adjustmentCreateSchema } from '@point/shared';

import { Can } from '../../../common/access/declarations.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited, IdempotencyKey, Idempotent } from '../../platform/index.js';
import { Adjustments } from './adjustments.js';
import { STOCK_ADJUST } from './audit-actions.js';
import { callerActor } from './stock-reach.js';

// P6.STK.07 — the manual adjustment (add-stock-levels-usage design D2 · D10 · P6-RULE-07).
@Controller('v1/stock-adjustments')
export class StockAdjustmentsController {
  constructor(private readonly adjustments: Adjustments) {}

  /** `stock.adjust` for the branch of the body, + `Idempotency-Key`. */
  @Post()
  @Can('stock.adjust', { branch: 'body.branch_id' })
  @Idempotent()
  @Audited({ actions: [STOCK_ADJUST] })
  record(
    @ZBody(adjustmentCreateSchema) body: AdjustmentCreate,
    @IdempotencyKey() key: string,
  ): Promise<MovementResult> {
    return this.adjustments.record(body, key, callerActor());
  }
}
