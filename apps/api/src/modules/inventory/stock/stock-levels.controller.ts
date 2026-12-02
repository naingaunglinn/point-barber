import { Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  type CursorPage,
  type RecomputeBody,
  type RecomputeResult,
  type StockLevel,
  type StockLevelUpdate,
  type StockLevelsQuery,
  recomputeBodySchema,
  stockLevelUpdateSchema,
  stockLevelsQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { STOCK_LEVELS_RECOMPUTED, STOCK_THRESHOLD_UPDATE } from './audit-actions.js';
import { EMPTY_PAGE, outsideScope } from './empty-page.js';
import { StockLevels } from './stock-levels.js';
import { assertRecomputeBranch, callerGrants } from './stock-reach.js';

// The levels routes P6.STK.01 / 02 / 08 (add-stock-levels-usage design D2 · API-PERM-02: one access
// declaration each). `recompute` is declared before the `:branch_id/:product_id` route.
@Controller('v1/stock-levels')
export class StockLevelsController {
  constructor(private readonly levels: StockLevels) {}

  /** P6.STK.01 — any `stock.*` code (`stock.view⁺`), the rows of the branches it reaches. */
  @Get()
  @CanView('stock')
  list(@ZQuery(stockLevelsQuerySchema) query: StockLevelsQuery): Promise<CursorPage<StockLevel>> {
    const scope = toReadScope(AccessContext.scope());
    if (outsideScope(scope, query.branch_id)) return Promise.resolve(EMPTY_PAGE);
    return this.levels.list(query, scope);
  }

  /**
   * P6.STK.08 — `stock.update`. No branch path: the guard's optional empty path would pass company scope only
   * (decide() row 5), so level `shared` lets any holder through and the branch is checked here (design D2).
   */
  @Post('recompute')
  @HttpCode(200)
  @Can('stock.update', { level: 'shared' })
  @Audited({ actions: [STOCK_LEVELS_RECOMPUTED] })
  recompute(@ZBody(recomputeBodySchema) body: RecomputeBody): Promise<RecomputeResult> {
    const grants = callerGrants();
    assertRecomputeBranch(grants, body.branch_id);
    return this.levels.recompute(body, grants);
  }

  /** P6.STK.02 — `stock.update` for the branch of the path. */
  @Patch(':branch_id/:product_id')
  @Can('stock.update', { branch: 'params.branch_id' })
  @Audited({ actions: [STOCK_THRESHOLD_UPDATE] })
  update(
    @Param('branch_id') branchId: string,
    @Param('product_id') productId: string,
    @ZBody(stockLevelUpdateSchema) body: StockLevelUpdate,
  ): Promise<StockLevel> {
    return this.levels.setThreshold(branchId, productId, body);
  }
}
