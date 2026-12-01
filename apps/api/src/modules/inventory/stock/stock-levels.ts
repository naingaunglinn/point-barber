import { Injectable } from '@nestjs/common';
import type {
  CursorPage,
  RecomputeBody,
  RecomputeResult,
  StockLevel,
  StockLevelUpdate,
  StockLevelsQuery,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import type { ReadScope } from '../../../common/access/read-scope.js';
import { notBuilt } from './not-built.js';

// The levels service of P6.STK.01 / 02 / 08 (design D1 · D4 · D7 · D11). Task 2.5 gives the controller its
// surface; each method is built in the task named on it and throws until then.
@Injectable()
export class StockLevels {
  /** P6.STK.01 — task 4.2. */
  list(_query: StockLevelsQuery, _scope: ReadScope): Promise<CursorPage<StockLevel>> {
    return notBuilt('4.2');
  }

  /** P6.STK.02 — task 3.5. */
  setThreshold(
    _branchId: string,
    _productId: string,
    _body: StockLevelUpdate,
    _actor: Actor,
  ): Promise<StockLevel> {
    return notBuilt('3.5');
  }

  /** P6.STK.08 — task 5.1. */
  recompute(_body: RecomputeBody, _grants: GrantSet, _actor: Actor): Promise<RecomputeResult> {
    return notBuilt('5.1');
  }
}
