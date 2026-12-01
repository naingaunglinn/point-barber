import { Controller, Get, Post } from '@nestjs/common';
import {
  type MovementResult,
  type OwnUsagesQuery,
  type StockMovement,
  type UsageCreate,
  ownUsagesQuerySchema,
  usageCreateSchema,
} from '@point/shared';

import { Can, Self } from '../../../common/access/declarations.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited, IdempotencyKey, Idempotent } from '../../platform/index.js';
import { STOCK_USAGE } from './audit-actions.js';
import { StockMovements } from './stock-movements.js';
import { assertUsageBranch, callerActor, callerGrants } from './stock-reach.js';
import { Usages } from './usages.js';

// P6.STK.05 — "Used up a bottle / box" (add-stock-levels-usage design D2 · D9 · P6-RULE-06).
@Controller('v1/stock-usages')
export class StockUsagesController {
  constructor(private readonly usages: Usages) {}

  /**
   * `stock.usage` + `Idempotency-Key`. No branch path: a barber at branch scope who sends no `branch_id`
   * would get 403 `company_scope_required` from decide() row 5, so level `shared` lets any holder through;
   * a `branch_id` sent is checked here (403 `out_of_scope`), the resolved branch by the service (D9).
   */
  @Post()
  @Can('stock.usage', { level: 'shared' })
  @Idempotent()
  @Audited({ actions: [STOCK_USAGE] })
  record(
    @ZBody(usageCreateSchema) body: UsageCreate,
    @IdempotencyKey() key: string,
  ): Promise<MovementResult> {
    if (body.branch_id !== undefined && body.branch_id !== null) {
      assertUsageBranch(callerGrants(), body.branch_id);
    }
    return this.usages.record(body, key, callerActor(), callerGrants());
  }
}

// P6.STK.06 — the caller's own usages (design D7 · SL5 ★).
@Controller('v1/me/stock-usages')
export class MyStockUsagesController {
  constructor(private readonly movements: StockMovements) {}

  @Get()
  @Self()
  list(@ZQuery(ownUsagesQuerySchema) query: OwnUsagesQuery): Promise<{ items: StockMovement[] }> {
    return this.movements.listOwn(callerActor().user_id, query);
  }
}
