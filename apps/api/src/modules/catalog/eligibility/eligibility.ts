import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { CatalogRepository } from '../repositories/catalog.repository.js';
import { type DayEligibility, eligibilityByDate } from './eligible-by-date.js';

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
   * Whether the employee may do the service at a customer's home on `date`: a non-archived eligibility row of (employee,
   * branch, service) effective that day with `home_allowed` (P2-RULE-06 · NV-1 = A). The check START makes for a
   * performer who is not the booked barber, and the HOME walk-in for an added service.
   */
  isHomeAllowed(
    db: Tx,
    key: { employee_id: string; branch_id: string; service_id: string; date: string },
  ): Promise<boolean> {
    return this.repository.hasEligibility(db, key, { home: true });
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

  /**
   * Per date `from … to` (every date has an entry) the employees eligible for every one of `service_ids`
   * at the branch — the definition of `isEligible` (a non-archived row effective that day; at HOME with
   * `home_allowed`) in one query (add-availability-lookup design D1 · D3 step 5). `employee_ids` narrows
   * the rows read. Each day also keeps the services each employee holds, so that "not eligible" can name
   * the items without a second query.
   */
  async eligibleByDate(
    db: Tx,
    key: {
      branch_id: string;
      service_ids: readonly string[];
      home: boolean;
      from: string;
      to: string;
      employee_ids?: readonly string[];
    },
  ): Promise<Map<string, DayEligibility>> {
    const rows = await this.repository.eligibilityRowsOverlapping(db, {
      branch_id: key.branch_id,
      service_ids: key.service_ids,
      from: key.from,
      to: key.to,
      ...(key.employee_ids === undefined ? {} : { employee_ids: key.employee_ids }),
    });
    return eligibilityByDate(rows, key);
  }
}

/** One (employee, service, date) the conflicts list asks about; `home` = a HOME booking. */
export interface EligibilityPair {
  readonly employee_id: string;
  readonly service_id: string;
  readonly date: string;
  readonly home: boolean;
}
