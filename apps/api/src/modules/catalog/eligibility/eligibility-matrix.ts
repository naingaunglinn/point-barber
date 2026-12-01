import { Injectable } from '@nestjs/common';
import { type EligibilityMatrix, ErrorCode, type Locale, todayMmt } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { assertWithinCeiling } from '../../../common/limits.js';
import { Assignments, DisplayNames, PeopleDirectory } from '../../people/index.js';
import { EligibilityRepository } from '../repositories/eligibility.repository.js';

export interface MatrixInput {
  readonly branch_id: string;
  /** Default: today in Myanmar Time. */
  readonly as_of?: string | undefined;
  readonly employee_id?: string | undefined;
  readonly service_id?: string | undefined;
}

// P2.ELG.01 — one branch as of a date (add-service-eligibility design D5 · D-EMP-05 · P2-RULE-01): the
// employees assigned there on the date (any status — reading 8) × the non-archived services with an
// ACTIVE `branch_services` row, and a cell only where the pair is eligible on the date (spec requirement
// 1: the one definition). Three queries, no N+1; employees by employee code, services in catalogue order.
@Injectable()
export class EligibilityMatrixReader {
  constructor(
    private readonly repository: EligibilityRepository,
    private readonly assignments: Assignments,
    private readonly names: DisplayNames,
    private readonly directory: PeopleDirectory,
    private readonly clock: Clock,
  ) {}

  /** An unknown branch id is 404 `not_found`, for a company-scope holder too (P2.ELG.01 / 02). */
  async requireBranch(branchId: string): Promise<void> {
    const found = isUuid(branchId) ? await this.directory.branchSummaries([branchId]) : [];
    if (found.length === 0) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
  }

  async read(db: Tx, input: MatrixInput, locale: Locale): Promise<EligibilityMatrix> {
    const asOf = input.as_of ?? todayMmt(this.clock.now());
    const assigned = await this.assignments.employeesAssignedOn(db, {
      branch_id: input.branch_id,
      date: asOf,
    });
    const employeeIds =
      input.employee_id === undefined
        ? assigned
        : assigned.filter((id) => id === input.employee_id);
    const services = assertWithinCeiling(
      await this.repository.soldServices(db, input.branch_id, input.service_id),
      'EligibilityMatrixReader.services',
    );
    const names = await this.names.ofEmployees(employeeIds, locale);
    const cells =
      employeeIds.length === 0 || services.length === 0
        ? []
        : await this.repository.cellsOn(db, {
            branch_id: input.branch_id,
            employee_ids: employeeIds,
            service_ids: services.map((service) => service.id),
            date: asOf,
          });
    // The cells come ordered by id; the screen reads them by employee × service, so they follow the lists.
    const order = new Map(employeeIds.map((id, index) => [id, index]));
    const column = new Map(services.map((service, index) => [service.id, index]));
    cells.sort(
      (a, b) =>
        (order.get(a.employee_id) ?? 0) - (order.get(b.employee_id) ?? 0) ||
        (column.get(a.service_id) ?? 0) - (column.get(b.service_id) ?? 0),
    );
    return {
      branch_id: input.branch_id,
      as_of: asOf,
      employees: employeeIds.map((id) => ({ employee_id: id, display_name: names.get(id) ?? '' })),
      services: services.map((service) => ({
        service_id: service.id,
        name_mm: service.name_mm,
        name_en: service.name_en,
      })),
      cells: cells.map((cell) => ({
        employee_id: cell.employee_id,
        branch_id: cell.branch_id,
        service_id: cell.service_id,
        home_allowed: cell.home_allowed,
        effective_from: cell.effective_from,
        effective_to: cell.effective_to,
      })),
    };
  }
}
