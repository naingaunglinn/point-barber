import { Injectable } from '@nestjs/common';
import type { SupplierPick } from '@point/shared';

import { PrismaService } from '../../../common/database/prisma.service.js';
import { PurchasesRepository } from '../repositories/purchases.repository.js';

/** P6.SUP.02: at most this many rows (PU9 ★). */
export const SUPPLIER_PICKER_MAX = 100;

// The supplier picker of the purchase form (add-purchases design D9 · P6.SUP.02 · owner D2 · PU9 ★): the ACTIVE,
// non-archived suppliers by name, any signed-in staff member, `id` and `name` only.
@Injectable()
export class SupplierPicker {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: PurchasesRepository,
  ) {}

  async list(q: string | undefined): Promise<SupplierPick[]> {
    return this.repository.suppliersForPicker(this.prisma, q, SUPPLIER_PICKER_MAX);
  }
}
