import { Injectable } from '@nestjs/common';
import { type EmployeePickDto, type PickableQuery, localized, todayMmt } from '@point/shared';

import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { DisplayNames } from '../directory/display-names.js';
import { EligibilityFilter } from './eligibility-filter.js';
import { EmployeePickerRepository, type PickableRow } from './employee-picker.repository.js';

// P1.EMP.09 — the lightweight employee picker (add-service-prices design D8 · P2-RULE-06 · API-PERM-03 ·
// AD-L10N-03). Any signed-in staff member; the guard hands over the read scope. `branch_id` outside it is an
// empty list, not an error; without `branch_id` the branches of the read scope are used. With a `service_id`
// only the employees eligible for every listed service at their branch on the date stay, and with `home` the
// eligibility rows must also allow home work. `EmployeePick.branch_ids` = the employee's branches on the date.
@Injectable()
export class EmployeePicker {
  constructor(
    private readonly repository: EmployeePickerRepository,
    private readonly eligibility: EligibilityFilter,
    private readonly names: DisplayNames,
    private readonly clock: Clock,
  ) {}

  async list(db: Tx, query: PickableQuery, scope: ReadScope): Promise<EmployeePickDto[]> {
    if (query.branch_id !== undefined && !inReadScope(scope, query.branch_id)) return [];
    const date = query.date ?? todayMmt(this.clock.now());
    const rows = await this.repository.assignedOn(db, {
      branch_ids: query.branch_id === undefined ? scope : [query.branch_id],
      date,
    });
    const kept = await this.eligible(db, rows, query, date);
    const locale = await this.names.callerLocale();
    const branchesOf = await this.repository.branchesOf(db, [...kept], date);
    const seen = new Set<string>();
    const items: EmployeePickDto[] = [];
    for (const row of rows) {
      if (!kept.has(row.employee_id) || seen.has(row.employee_id)) continue;
      seen.add(row.employee_id);
      items.push({
        id: row.employee_id,
        employee_code: row.employee_code,
        name_mm: row.name_mm,
        name_en: row.name_en,
        photo_url: row.photo_url,
        display_name: localized(row, 'name', locale),
        branch_ids: branchesOf.get(row.employee_id) ?? [row.branch_id],
      });
    }
    return items;
  }

  /**
   * The employees that pass the eligibility filter. A request without `service_id` keeps everyone (`home`
   * alone has no service to check). Each branch is asked on its own, so an employee kept at any of the
   * listed branches stays.
   */
  private async eligible(
    db: Tx,
    rows: readonly PickableRow[],
    query: PickableQuery,
    date: string,
  ): Promise<Set<string>> {
    const services = [...new Set(query.service_id ?? [])];
    if (services.length === 0) return new Set(rows.map((row) => row.employee_id));
    const byBranch = new Map<string, string[]>();
    for (const row of rows) {
      byBranch.set(row.branch_id, [...(byBranch.get(row.branch_id) ?? []), row.employee_id]);
    }
    const kept = new Set<string>();
    for (const [branchId, employeeIds] of byBranch) {
      const ids = await this.eligibility.keep(db, {
        branch_id: branchId,
        service_ids: services,
        home: query.home,
        date,
        employee_ids: employeeIds,
      });
      for (const id of ids) kept.add(id);
    }
    return kept;
  }
}
