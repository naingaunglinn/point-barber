import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The port `PurchaseLabels` (add-expenses-incomes design D1 · P7-RULE-15 · ADR-001 rule 1 · CG-ARCH-04): what
// `finance` reads from `inventory` to describe an expense of source 4 — the invoice reference and the supplier's
// name of the purchase. It is declared here and implemented by `inventory` (`PurchaseLabelsAdapter`, add-purchases
// design D1), registered at start-up as `SalesStockRegistry` is, so `finance` never imports `inventory`.
// The expense description needs it, so a start without an implementation throws on first use.

export interface PurchaseLabels {
  /** `{ invoice_reference, supplier_name }` — each null when absent; an archived supplier is still named. */
  describe(
    db: Tx,
    purchaseId: string,
  ): Promise<{ invoice_reference: string | null; supplier_name: string | null }>;
}

/** Where `inventory` registers its implementation at start-up. */
@Injectable()
export class PurchaseLabelsRegistry {
  private port: PurchaseLabels | undefined;

  use(port: PurchaseLabels): void {
    this.port = port;
  }

  get labels(): PurchaseLabels {
    if (this.port === undefined) {
      throw new Error('No PurchaseLabels registered (InventoryModule not loaded)');
    }
    return this.port;
  }
}
