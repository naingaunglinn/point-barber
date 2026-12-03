import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { PurchaseLabels } from '../../finance/index.js';
import { PurchasesRepository } from '../repositories/purchases.repository.js';

// The implementation of the port `PurchaseLabels` that `finance` declares (add-expenses-incomes design D1 ·
// add-purchases task 3.4 · P7-RULE-15): the invoice reference and the supplier's name of a purchase, for the
// description of its expense "Purchase <invoice> — <supplier>". Registered in `InventoryModule.onModuleInit`.
// A supplier archived after drafting is still named: the name is read, not its status.

@Injectable()
export class PurchaseLabelsAdapter implements PurchaseLabels {
  constructor(private readonly repository: PurchasesRepository) {}

  async describe(
    db: Tx,
    purchaseId: string,
  ): Promise<{ invoice_reference: string | null; supplier_name: string | null }> {
    const purchase = await this.repository.find(db, purchaseId);
    if (purchase === null) throw new Error(`purchase ${purchaseId} not found`);
    const supplier =
      purchase.supplier_id === null
        ? null
        : await this.repository.supplier(db, purchase.supplier_id);
    return { invoice_reference: purchase.invoice_reference, supplier_name: supplier?.name ?? null };
  }
}
