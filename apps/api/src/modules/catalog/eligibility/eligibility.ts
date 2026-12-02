import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { CatalogRepository } from '../repositories/catalog.repository.js';

// Eligibility is per employee × branch × service, effective-dated (P2-RULE-06 · D-EMP-05). A walk-in
// line for a service the barber is not eligible for is recorded anyway with the warning `not_eligible`
// (add-walkin-visit-checkout design D1); this is the lookup behind that warning.
@Injectable()
export class Eligibility {
  constructor(private readonly repository: CatalogRepository) {}

  isEligible(
    db: Tx,
    key: { employee_id: string; branch_id: string; service_id: string; date: string },
  ): Promise<boolean> {
    return this.repository.hasEligibility(db, key);
  }

  /**
   * The pairs among `pairs` that are eligible — the definition of `isEligible` over many pairs in one
   * query (add-schedule-roster design D1): a non-archived row of (employee, branch, service) effective on
   * the date, and for a HOME pair (`home`) one with `home_allowed`.
   */
  async eligibleSet(
    db: Tx,
    key: { branch_id: string; pairs: readonly EligibilityPair[] },
  ): Promise<EligibilityPair[]> {
    if (key.pairs.length === 0) return [];
    const dates = key.pairs.map((pair) => pair.date).sort();
    const rows = await this.repository.eligibilityRowsOverlapping(db, {
      branch_id: key.branch_id,
      employee_ids: [...new Set(key.pairs.map((pair) => pair.employee_id))],
      service_ids: [...new Set(key.pairs.map((pair) => pair.service_id))],
      from: dates[0] ?? '',
      to: dates.at(-1) ?? '',
    });
    return key.pairs.filter((pair) =>
      rows.some(
        (row) =>
          row.employee_id === pair.employee_id &&
          row.service_id === pair.service_id &&
          row.effective_from <= pair.date &&
          (row.effective_to === null || pair.date <= row.effective_to) &&
          (!pair.home || row.home_allowed),
      ),
    );
  }
}

/** One (employee, service, date) the conflicts list asks about; `home` = a HOME booking. */
export interface EligibilityPair {
  readonly employee_id: string;
  readonly service_id: string;
  readonly date: string;
  readonly home: boolean;
}
