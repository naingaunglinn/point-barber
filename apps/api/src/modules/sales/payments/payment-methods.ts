import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type PaymentMethodListRow,
  PaymentMethodsRepository,
} from '../repositories/payment-methods.repository.js';

// The interface other modules call to read one payment method (add-payment-methods-admin design D1 ·
// ADR-001 rule 1 · CG-ARCH-01): exported through `sales/index.ts`, a thin layer over the repository's
// `find` and `byCode`, which stay internal.
@Injectable()
export class PaymentMethods {
  constructor(private readonly repository: PaymentMethodsRepository) {}

  /** The method with this id, archived or not; null when there is none. */
  find(db: Tx, id: string): Promise<PaymentMethodListRow | null> {
    return this.repository.find(db, id);
  }

  /** The method with this code (CASH, KBZPAY, …); null when there is none. */
  byCode(db: Tx, code: string): Promise<PaymentMethodListRow | null> {
    return this.repository.byCode(db, code);
  }
}
