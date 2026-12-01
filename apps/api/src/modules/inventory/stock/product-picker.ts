import { Injectable } from '@nestjs/common';
import type { ProductPick, ProductPickerQuery } from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { notBuilt } from './not-built.js';

// P6.PRD.02 — the product picker (design D8). Task 2.5 gives the controller its surface; the query is built
// in task 4.6 and throws until then.
@Injectable()
export class ProductPicker {
  /** Task 4.6. */
  list(_query: ProductPickerQuery, _scope: ReadScope, _userId: string): Promise<ProductPick[]> {
    return notBuilt('4.6');
  }
}
