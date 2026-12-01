import { Controller, Get, Param } from '@nestjs/common';
import {
  type CursorPage,
  type StockMovement,
  type StockMovementsQuery,
  stockMovementsQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { CanView } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { EMPTY_PAGE, outsideScope } from './empty-page.js';
import { StockMovements } from './stock-movements.js';

// The movement reads P6.STK.03 / 04 (add-stock-levels-usage design D2). The ledger has no write route: a
// correction is a new movement (D-STK-06).
@Controller('v1/stock-movements')
export class StockMovementsController {
  constructor(private readonly movements: StockMovements) {}

  /** P6.STK.03 — any `stock.*` code, the movements of the branches it reaches. */
  @Get()
  @CanView('stock')
  list(
    @ZQuery(stockMovementsQuerySchema) query: StockMovementsQuery,
  ): Promise<CursorPage<StockMovement>> {
    const scope = toReadScope(AccessContext.scope());
    if (outsideScope(scope, query.branch_id)) return Promise.resolve(EMPTY_PAGE);
    return this.movements.list(query, scope);
  }

  /** P6.STK.04 — one movement; the entity loader (`StockAccess`) answers 404 outside the scope. */
  @Get(':id')
  @CanView('stock', { branch: 'params.id→entity.branch_id' })
  get(@Param('id') id: string): Promise<StockMovement> {
    return this.movements.get(id);
  }
}
