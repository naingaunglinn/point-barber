import { Injectable } from '@nestjs/common';
import type { PaymentMethodDto, PaymentMethodListQuery } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { toPaymentMethodDto } from '../payments/payments.js';
import { PaymentMethodsRepository } from '../repositories/payment-methods.repository.js';

// P4.PMT.01 — the list of the checkout and of Settings › Payment methods (add-payment-methods-admin
// design D1 · D4). The access check of `status=0` / `include_archived=true` is the controller's (D2);
// this reads what it is asked, by `sort_order` then `code`, bounded by READ_ROW_CEILING.
@Injectable()
export class PaymentMethodReads {
  constructor(private readonly repository: PaymentMethodsRepository) {}

  async list(db: Tx, query: PaymentMethodListQuery): Promise<PaymentMethodDto[]> {
    const rows = await this.repository.list(db, {
      statuses: query.status,
      includeArchived: query.include_archived,
    });
    return rows.map(toPaymentMethodDto);
  }
}
