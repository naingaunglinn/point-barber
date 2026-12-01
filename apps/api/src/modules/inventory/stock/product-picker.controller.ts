import { Controller, Get } from '@nestjs/common';
import { type ProductPick, type ProductPickerQuery, productPickerQuerySchema } from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Staff } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { outsideScope } from './empty-page.js';
import { ProductPicker } from './product-picker.js';
import { callerActor } from './stock-reach.js';

// P6.PRD.02 — the operational product picker (add-stock-levels-usage design D2 · D8). It is listed in
// `InventoryModule` before any controller with `GET /v1/products/:id`, so `/products/picker` is never taken
// for a product id.
@Controller('v1/products/picker')
export class ProductPickerController {
  constructor(private readonly picker: ProductPicker) {}

  /** Any signed-in staff member; a branch outside the caller's read scope answers an empty list. */
  @Get()
  @Staff()
  async list(
    @ZQuery(productPickerQuerySchema) query: ProductPickerQuery,
  ): Promise<{ items: ProductPick[] }> {
    const scope = toReadScope(AccessContext.scope());
    if (outsideScope(scope, query.branch_id)) return { items: [] };
    return { items: await this.picker.list(query, scope, callerActor().user_id) };
  }
}
