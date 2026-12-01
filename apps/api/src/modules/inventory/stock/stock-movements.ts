import { Injectable } from '@nestjs/common';
import type { CursorPage, OwnUsagesQuery, StockMovement, StockMovementsQuery } from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { notBuilt } from './not-built.js';

// The movement reads of P6.STK.03 / 04 / 06 (design D1 · D7). Task 2.5 gives the controllers their surface;
// each method is built in the task named on it and throws until then.
@Injectable()
export class StockMovements {
  /** P6.STK.03 — task 4.4. */
  list(_query: StockMovementsQuery, _scope: ReadScope): Promise<CursorPage<StockMovement>> {
    return notBuilt('4.4');
  }

  /** P6.STK.04 — task 4.4. */
  get(_id: string): Promise<StockMovement> {
    return notBuilt('4.4');
  }

  /** P6.STK.06 — task 4.4. */
  listOwn(_userId: string, _query: OwnUsagesQuery): Promise<{ items: StockMovement[] }> {
    return notBuilt('4.4');
  }
}
