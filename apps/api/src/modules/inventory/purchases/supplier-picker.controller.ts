import { Controller, Get } from '@nestjs/common';
import {
  type SupplierPick,
  type SupplierPickerQuery,
  supplierPickerQuerySchema,
} from '@point/shared';

import { Staff } from '../../../common/access/declarations.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { SupplierPicker } from './supplier-picker.js';

// P6.SUP.02 — the supplier picker (add-purchases design D2 · D9). It is listed in `InventoryModule` before any
// controller with `GET /v1/suppliers/:id` (add-product-catalogue D2), so `/suppliers/picker` is never taken for a
// supplier id.
@Controller('v1/suppliers/picker')
export class SupplierPickerController {
  constructor(private readonly picker: SupplierPicker) {}

  /** Any signed-in staff member, without a code. */
  @Get()
  @Staff()
  async list(
    @ZQuery(supplierPickerQuerySchema) query: SupplierPickerQuery,
  ): Promise<{ items: SupplierPick[] }> {
    return { items: await this.picker.list(query.q) };
  }
}
