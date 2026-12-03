import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  type CommissionPreviewItem,
  type CommissionPreviewQuery,
  businessDateOf,
  monthBounds,
  tierCommission,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { DisplayNames } from '../../people/index.js';
import { type PreviewRow, toPreviewItemDto } from '../dto/commission-dto.js';
import type { CommissionableRequest } from '../ports/commission-ports.js';
import { CommissionRegistry } from '../ports/commission-registry.js';
import { EmployeeCommissionPlansRepository } from '../repositories/employee-commission-plans.repository.js';

// P5.CMS.01 (add-commission-plans design D4 · D6 · P5-RULE-02 · ADR-015): the month preview, computed on the fly
// and stored nowhere. The controller runs it in one `REPEATABLE READ READ ONLY` snapshot with the 15 s statement
// timeout; here the work is a fixed number of reads whatever the number of employees: the assignments of the
// month (one read, bounded by the ceiling), the sales base of all of them (one call of the `CommissionableSales`
// port), the employee names and codes (one read of `people`). Money is a `bigint` until the DTO mapper.

export interface CommissionPreviewResult {
  readonly month: string;
  readonly generated_at: string;
  readonly items: CommissionPreviewItem[];
}

const dayOf = (day: BusinessDate): Date => new Date(`${day}T00:00:00Z`);
const later = (a: BusinessDate, b: BusinessDate): BusinessDate => (a > b ? a : b);
const earlier = (a: BusinessDate, b: BusinessDate): BusinessDate => (a < b ? a : b);

const codeOf = (row: PreviewRow): string => row.employee.employee_code ?? '';
/** Plain code-point order, the same on every machine (never a locale order). */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

@Injectable()
export class CommissionPreview {
  constructor(
    private readonly assignments: EmployeeCommissionPlansRepository,
    private readonly registry: CommissionRegistry,
    private readonly names: DisplayNames,
    private readonly clock: Clock,
  ) {}

  async forMonth(tx: Tx, query: CommissionPreviewQuery): Promise<CommissionPreviewResult> {
    const { first, last } = monthBounds(`${query.month}-01`);
    const generated_at = toMmtIso(this.clock.now());
    const rows = await this.assignments.inPeriod(tx, {
      from: dayOf(first),
      to: dayOf(last),
      ...(query.employee_id === undefined ? {} : { employee_ids: [query.employee_id] }),
      ...(query.branch_id === undefined ? {} : { branch_id: query.branch_id }),
    });
    if (rows.length === 0) return { month: query.month, generated_at, items: [] };

    // The item window is the assignment's days inside the month; thresholds are never prorated.
    const windows = rows.map((row) => ({
      row,
      from: later(businessDateOf(row.effective_from), first),
      to: earlier(row.effective_to === null ? last : businessDateOf(row.effective_to), last),
    }));
    const requests: CommissionableRequest[] = windows.map(({ row, from, to }) => ({
      key: row.id,
      employee_id: row.employee_id,
      branch_id: row.branch_id,
      from,
      to,
    }));
    const bases = await this.registry.sales.base(tx, requests);
    const employees = await this.names.refsOfEmployees(
      rows.map((row) => row.employee_id),
      await this.names.callerLocale(),
    );

    const built = windows.map(({ row, from, to }) => {
      const employee = employees.get(row.employee_id);
      const base = bases.get(row.id);
      if (employee === undefined || base === undefined) {
        throw new Error(`preview of assignment ${row.id}: employee or base is missing`);
      }
      const item: PreviewRow = {
        employee,
        assignment_id: row.id,
        branch_id: row.branch_id,
        window_from: from,
        window_to: to,
        commissionable_amount: base,
        result: tierCommission(
          row.plan.tiers.map((tier) => ({ ...tier, rate_percent: tier.rate_percent.toString() })),
          base,
        ),
      };
      return item;
    });
    // CP6 = A: employee code (empty codes last), then window_from, then the assignment id.
    built.sort(
      (a, b) =>
        Number(codeOf(a) === '') - Number(codeOf(b) === '') ||
        compare(codeOf(a), codeOf(b)) ||
        compare(a.window_from, b.window_from) ||
        compare(a.assignment_id, b.assignment_id),
    );
    return { month: query.month, generated_at, items: built.map(toPreviewItemDto) };
  }
}
