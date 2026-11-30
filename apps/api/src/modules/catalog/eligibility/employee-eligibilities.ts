import { Injectable } from '@nestjs/common';
import { type EmployeeEligibilities as EmployeeEligibilitiesDto, todayMmt } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { EligibilityRepository } from '../repositories/eligibility.repository.js';

export interface EmployeeRowsInput {
  readonly employee_id: string;
  /** Default: today in Myanmar Time; ignored with `include_history`. */
  readonly as_of?: string | undefined;
  readonly include_history: boolean;
  /** The branches of the caller's grants; `'all'` for the employee themself or a company-scope holder. */
  readonly branches: readonly string[] | 'all';
}

// P2.ELG.03 — an employee's non-archived rows (add-service-eligibility design D5 · readings 5 and 6):
// effective on `as_of`, or every one with `include_history`; a holder sees the branches the grant covers,
// the employee themself every branch (API-PERM-07).
@Injectable()
export class EmployeeEligibilities {
  constructor(
    private readonly repository: EligibilityRepository,
    private readonly clock: Clock,
  ) {}

  async list(db: Tx, input: EmployeeRowsInput): Promise<EmployeeEligibilitiesDto> {
    if (input.branches !== 'all' && input.branches.length === 0) return { items: [] };
    const rows = await this.repository.rowsOfEmployee(db, {
      employee_id: input.employee_id,
      branch_ids: input.branches,
      date: input.as_of ?? todayMmt(this.clock.now()),
      history: input.include_history,
    });
    return {
      items: rows.map((row) => ({
        employee_id: row.employee_id,
        branch_id: row.branch_id,
        service_id: row.service_id,
        home_allowed: row.home_allowed,
        effective_from: row.effective_from,
        effective_to: row.effective_to,
      })),
    };
  }
}
