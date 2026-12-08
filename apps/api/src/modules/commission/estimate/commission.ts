import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  type CommissionEstimate,
  type Mmk,
  estimateFromTotals,
  monthBounds,
  moneyToWire,
  windowInMonth,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { CommissionPlanReads } from '../plans/commission-plan-reads.js';
import { CommissionRegistry } from '../ports/commission-registry.js';

// `Commission.estimate` (add-commission-estimate design D3 · P5-RULE-02 · P4-RULE-20 · contract 9 · owner C12): the
// marginal tier commission of one sale on the month-to-date base. It writes and stores nothing, and it takes any
// `employee_id`: the gate (`OwnEarningsGate`) is the caller's, and the only allowed importer is
// `sales/commission/sale-commission-estimate.ts` (boundary test). Money is a `bigint` until the DTO.

const wire = (amount: bigint): number => moneyToWire(amount as Mmk);

export interface EstimateInput {
  readonly employee_id: string;
  readonly business_date: BusinessDate;
  /** The commissionable base of the sale, whole MMK. */
  readonly base_amount: bigint;
  readonly branch_id: string;
  /** Only sales finished before this instant count in the period-to-date base; absent for an OPEN sale. */
  readonly before?: Date;
}

@Injectable()
export class Commission {
  constructor(
    private readonly reads: CommissionPlanReads,
    private readonly registry: CommissionRegistry,
  ) {}

  /** `null` without an assignment of the employee that covers the branch on the date (CE1 = A). */
  async estimate(tx: Tx, input: EstimateInput): Promise<CommissionEstimate | null> {
    const assignment = await this.reads.assignmentOn(tx, {
      employee_id: input.employee_id,
      branch_id: input.branch_id,
      date: input.business_date,
    });
    if (assignment === null) return null;
    const window = windowInMonth(assignment, monthBounds(input.business_date));
    if (window === null) {
      throw new Error(
        `assignment ${assignment.assignment_id} does not meet ${input.business_date}`,
      );
    }
    const bases = await this.registry.sales.base(tx, [
      {
        key: 'ptd',
        employee_id: input.employee_id,
        branch_id: assignment.branch_id,
        from: window.from,
        to: window.to,
        ...(input.before === undefined ? {} : { before: input.before }),
      },
    ]);
    const ptd = bases.get('ptd') ?? 0n;
    return {
      estimate_amount: wire(estimateFromTotals(assignment.tiers, ptd, input.base_amount)),
      base_amount: wire(input.base_amount),
      month_to_date_base_amount: wire(ptd),
      note: 'final_at_month_end',
    };
  }
}
