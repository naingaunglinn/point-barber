import { Injectable } from '@nestjs/common';
import type { AdjustmentCreate, MovementResult } from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { notBuilt } from './not-built.js';

// P6.STK.07 — the manual adjustment (design D10). Task 2.5 gives the controller its surface; the write is
// built in task 3.4 and throws until then.
@Injectable()
export class Adjustments {
  /** Task 3.4. */
  record(_body: AdjustmentCreate, _key: string, _actor: Actor): Promise<MovementResult> {
    return notBuilt('3.4');
  }
}
