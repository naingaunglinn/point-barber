import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  type DashboardEarnings,
  type Mmk,
  type MyEarnings,
  dashboardEarningsSchema,
  monthBounds,
  monthOf,
  moneyToWire,
  myEarningsSchema,
  tierCommission,
  tierPosition,
  todayMmt,
  windowInMonth,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { type ActiveAssignment } from '../plans/active-assignment.js';
import { CommissionPlanReads } from '../plans/commission-plan-reads.js';
import type { CommissionableRequest } from '../ports/commission-ports.js';
import { CommissionRegistry } from '../ports/commission-registry.js';
import { OwnEarningsGate } from '../own-earnings-gate.js';

// `Earnings` (add-commission-estimate design D5 · P5.CMS.02 · P8.DSH.03 · P5-RULE-02): the barber's own figures of a
// month, from one function behind `GET /v1/me/earnings` and the dashboard section. `mine` has no gate inside — it is
// internal to `commission` (the route service and `forDashboard` check the flag first); `forDashboard` asks the gate
// itself. It reads only: the assignments of the month (one statement), the commissionable bases of the day, the month
// and every assignment (one call of the port), and the published run (one statement). Money is a `bigint` until the DTO.

const wire = (amount: bigint): number => moneyToWire(amount as Mmk);
const rate = (text: string): number => Number(text);

interface Slice {
  readonly assignment: ActiveAssignment;
  readonly base: bigint;
}

@Injectable()
export class Earnings {
  constructor(
    private readonly reads: CommissionPlanReads,
    private readonly registry: CommissionRegistry,
    private readonly gate: OwnEarningsGate,
    private readonly clock: Clock,
  ) {}

  /** The route's answer. Internal to `commission`: no gate here, the caller asks `OwnEarningsGate` first. */
  async mine(
    tx: Tx,
    employeeId: string,
    when: { readonly month: string; readonly day: BusinessDate },
  ): Promise<MyEarnings> {
    const bounds = monthBounds(`${when.month}-01`);
    const assignments = await this.reads.assignmentsInPeriod(tx, {
      employee_ids: [employeeId],
      from: bounds.first,
      to: bounds.last,
    });
    const windows = assignments.flatMap((assignment) => {
      const window = windowInMonth(assignment, bounds);
      return window === null ? [] : [{ assignment, window }];
    });
    const requests: CommissionableRequest[] = [
      { key: 'day', employee_id: employeeId, branch_id: null, from: when.day, to: when.day },
      {
        key: 'month',
        employee_id: employeeId,
        branch_id: null,
        from: bounds.first,
        to: bounds.last,
      },
      ...windows.map(({ assignment, window }) => ({
        key: assignment.assignment_id,
        employee_id: employeeId,
        branch_id: assignment.branch_id,
        from: window.from,
        to: window.to,
      })),
    ];
    const bases = await this.registry.sales.base(tx, requests);
    const slices: Slice[] = windows.map(({ assignment }) => ({
      assignment,
      base: bases.get(assignment.assignment_id) ?? 0n,
    }));
    const noPlan = slices.length === 0;
    let commissionable = 0n;
    let estimate = 0n;
    for (const { assignment, base } of slices) {
      commissionable += base;
      const share = tierCommission(assignment.tiers, base).commission_amount;
      estimate += share;
    }
    const final = await this.registry.published.find(tx, {
      employee_id: employeeId,
      month_start: bounds.first,
      month_end: bounds.last,
    });
    return myEarningsSchema.parse({
      month: when.month,
      today_sales_amount: wire(bases.get('day') ?? 0n),
      month_sales_amount: wire(bases.get('month') ?? 0n),
      commissionable_amount: wire(commissionable),
      commission_estimate_amount: noPlan ? null : wire(estimate),
      ...this.tiers(when.month, slices),
      no_plan: noPlan,
      final:
        final === null
          ? null
          : { commission_amount: wire(final.commission_amount), entry_id: final.entry_id },
      note: 'final_at_month_end',
    });
  }

  /**
   * `MyDashboard.earnings` (P8.DSH.03): `null` while the employee's flag is OFF, else the four members of the table of
   * design D5. The one allowed importer is the *My day* service of `add-dashboards`, which passes the caller's own id.
   */
  async forDashboard(
    tx: Tx,
    employeeId: string,
    date: BusinessDate,
  ): Promise<DashboardEarnings | null> {
    if (!(await this.gate.isOn(employeeId))) return null;
    const mine = await this.mine(tx, employeeId, { month: monthOf(date), day: date });
    const [commission, note] = mine.no_plan
      ? [null, 'no_plan' as const]
      : mine.final === null
        ? [mine.commission_estimate_amount, 'final_at_month_end' as const]
        : [mine.final.commission_amount, 'final' as const];
    return dashboardEarningsSchema.parse({
      today_sales_amount: mine.today_sales_amount,
      month_sales_amount: mine.month_sales_amount,
      commission_estimate_amount: commission,
      note,
    });
  }

  /**
   * `current_tier` and `next_tier` only for the current month with exactly one assignment active today (recorded
   * reading 7), else both null.
   */
  private tiers(month: string, slices: readonly Slice[]) {
    const none = { current_tier: null, next_tier: null };
    const today = todayMmt(this.clock.now());
    if (month !== monthOf(today)) return none;
    const active = slices.filter(
      ({ assignment }) =>
        assignment.effective_from <= today &&
        (assignment.effective_to === null || assignment.effective_to >= today),
    );
    const [only] = active;
    if (active.length !== 1 || only === undefined) return none;
    const { current, next } = tierPosition(only.assignment.tiers, only.base);
    return {
      current_tier: {
        from_amount: wire(current.from_amount),
        to_amount: current.to_amount === null ? null : wire(current.to_amount),
        rate_percent: rate(current.rate_percent),
      },
      next_tier:
        next === null
          ? null
          : {
              from_amount: wire(next.from_amount),
              rate_percent: rate(next.rate_percent),
              remaining_amount: wire(next.remaining_amount),
            },
    };
  }
}
