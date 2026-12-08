import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  type CommissionEstimate,
  SaleStatus,
  businessDateOf,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Commission, OwnEarningsGate } from '../../commission/index.js';
import type { VisitForSale } from '../ports/visits-port.js';
import type { SaleRow } from '../repositories/sales.repository.js';
import { SaleCommissionBase } from './sale-commission-base.js';

// `Sale.commission_estimate` (add-commission-estimate design D6 · P4-RULE-20 · P4.SAL.02 · D-COM-04 · D-DSH-03 ·
// AD-PERM-05): filled for the caller only when the caller performs a SERVICE line of the sale and their own-earnings
// flag is ON, `null` for everyone else, and `null` when the performer has no plan covering the branch and date
// (owner CE1 = A). The order puts the cheapest test first: a CANCELLED sale, the flag (the default is OFF), the base,
// the dates, then `Commission.estimate`. Computed on every build and stored nowhere. Called by `SaleView.build`, after
// the writes of the action it answers, never inside a locked section. The only importer of `Commission.estimate`.
@Injectable()
export class SaleCommissionEstimate {
  constructor(
    private readonly gate: OwnEarningsGate,
    private readonly bases: SaleCommissionBase,
    private readonly commission: Commission,
    private readonly clock: Clock,
  ) {}

  async of(
    db: Tx,
    sale: SaleRow,
    visit: VisitForSale | null,
    employeeId: string,
  ): Promise<CommissionEstimate | null> {
    if (sale.status === SaleStatus.CANCELLED) return null;
    if (!(await this.gate.isOn(employeeId))) return null;
    const base = await this.bases.forPerformer(db, sale.id, employeeId);
    if (base === null) return null;
    const finished = sale.status === SaleStatus.FINISHED;
    const date = this.dateOf(sale, visit, finished);
    return this.commission.estimate(db, {
      employee_id: employeeId,
      business_date: date,
      base_amount: base,
      branch_id: sale.branch_id,
      ...(finished && sale.finished_at !== null ? { before: sale.finished_at } : {}),
    });
  }

  /** FINISHED: the sale's own `business_date`; OPEN: the late-entry visit's date, else today (Myanmar). */
  private dateOf(sale: SaleRow, visit: VisitForSale | null, finished: boolean): BusinessDate {
    if (finished && sale.business_date !== null) return businessDateOf(sale.business_date);
    if (visit?.is_late_entry === true) return visit.business_date;
    return todayMmt(this.clock.now());
  }
}
