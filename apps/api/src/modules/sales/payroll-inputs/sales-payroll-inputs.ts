import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type {
  InputPage,
  Paged,
  RefundItemRow,
  SaleServiceLine,
  SalesInputs,
} from '../../payroll/index.js';
import { PayrollInputsRepository } from '../repositories/payroll-inputs.repository.js';

// `SalesPayrollInputs` — the `SalesInputs` port of `payroll` (add-payroll-runs design D1 · task 3.2),
// registered in `SalesModule.onModuleInit`. Pages are cut by the primary key: the repository reads one row
// over the limit to know whether another page follows, and `next` is the key of the last row returned.
@Injectable()
export class SalesPayrollInputs implements SalesInputs {
  constructor(private readonly repository: PayrollInputsRepository) {}

  async serviceLines(tx: Tx, page: InputPage & { cutoff: Date }): Promise<Paged<SaleServiceLine>> {
    const rows = await this.repository.serviceLines(tx, page);
    return cut(rows, page.limit, (row) => row.sale_item_id);
  }

  async refundItems(
    tx: Tx,
    page: InputPage & { recorded_after?: Date },
  ): Promise<Paged<RefundItemRow>> {
    const rows = await this.repository.refundItems(tx, page);
    return cut(rows, page.limit, (row) => row.refund_item_id);
  }
}

function cut<T>(rows: readonly T[], limit: number, key: (row: T) => string): Paged<T> {
  if (rows.length <= limit) return { rows, next: null };
  const kept = rows.slice(0, limit);
  const last = kept[kept.length - 1];
  return { rows: kept, next: last === undefined ? null : key(last) };
}
