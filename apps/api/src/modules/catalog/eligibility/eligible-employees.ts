import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { EligibilityFilterKey } from '../../people/index.js';
import { EligibilityRepository } from '../repositories/eligibility.repository.js';

// The implementation of the port `EligibilityFilter` of `people` (add-service-prices design D1 · D8 ·
// P2-RULE-06): of the given employees, those with a non-archived eligibility row at the branch effective on
// the date (both ends inclusive) for EVERY listed service — and, for `home`, with `home_allowed` on each.
// The rows are the ones `Eligibility.isEligible` reads (add-service-eligibility spec requirement 1).
@Injectable()
export class EligibleEmployees {
  constructor(private readonly repository: EligibilityRepository) {}

  async keep(db: Tx, key: EligibilityFilterKey): Promise<string[]> {
    const services = [...new Set(key.service_ids)];
    if (services.length === 0 || key.employee_ids.length === 0) return [...key.employee_ids];
    const rows = await this.repository.cellsOn(db, {
      branch_id: key.branch_id,
      employee_ids: key.employee_ids,
      service_ids: services,
      date: key.date,
    });
    const covered = new Map<string, Set<string>>();
    for (const row of rows) {
      if (key.home && !row.home_allowed) continue;
      covered.set(row.employee_id, (covered.get(row.employee_id) ?? new Set()).add(row.service_id));
    }
    return key.employee_ids.filter((id) => covered.get(id)?.size === services.length);
  }
}
