import { Injectable } from '@nestjs/common';
import type { MovementResult, UsageCreate } from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { notBuilt } from './not-built.js';

// P6.STK.05 — "Used up a bottle / box" (design D9). Task 2.5 gives the controller its surface; the write is
// built in task 3.3 and throws until then.
@Injectable()
export class Usages {
  /** Task 3.3. */
  record(_body: UsageCreate, _key: string, _actor: Actor): Promise<MovementResult> {
    return notBuilt('3.3');
  }
}
