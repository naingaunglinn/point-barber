import type { BusinessDate } from '@point/shared';

import { businessDaysBetween } from '../../../common/business-days.js';

// The definition of `Eligibility.isEligible` over a range of dates (add-availability-lookup design D1 ·
// P2-RULE-06 · D-EMP-05): an employee is eligible for a service on a date when a non-archived row of
// (employee, branch, service) is effective that day — and at HOME one with `home_allowed`. Pure.

export interface EligibilityRow {
  readonly employee_id: string;
  readonly service_id: string;
  readonly effective_from: string;
  readonly effective_to: string | null;
  readonly home_allowed: boolean;
}

/** What one date holds. */
export interface DayEligibility {
  /** The employees eligible for every requested service, by id. */
  readonly eligible: readonly string[];
  /** Per employee with at least one row that day: the requested services they are eligible for. */
  readonly services: ReadonlyMap<string, ReadonlySet<string>>;
}

export function eligibilityByDate(
  rows: readonly EligibilityRow[],
  key: {
    readonly service_ids: readonly string[];
    readonly home: boolean;
    readonly from: BusinessDate;
    readonly to: BusinessDate;
  },
): Map<BusinessDate, DayEligibility> {
  const wanted = new Set(key.service_ids);
  const days = new Map<BusinessDate, DayEligibility>();
  for (const date of businessDaysBetween(key.from, key.to)) {
    const services = new Map<string, Set<string>>();
    for (const row of rows) {
      if (!wanted.has(row.service_id)) continue;
      if (row.effective_from > date || (row.effective_to !== null && row.effective_to < date))
        continue;
      if (key.home && !row.home_allowed) continue;
      const held = services.get(row.employee_id) ?? new Set<string>();
      held.add(row.service_id);
      services.set(row.employee_id, held);
    }
    const eligible = [...services]
      .filter(([, held]) => held.size === wanted.size)
      .map(([employeeId]) => employeeId)
      .sort();
    days.set(date, { eligible, services });
  }
  return days;
}
