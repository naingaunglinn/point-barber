import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The assignment rows behind P1.EMP.09 (add-service-prices design D8): the employees with an
// `employee_branches` row effective on a date (both ends inclusive), each with the branch of that row. No
// status filter: the contract names none (reading 14).

export interface PickableRow {
  readonly employee_id: string;
  readonly branch_id: string;
  readonly employee_code: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly photo_url: string | null;
}

@Injectable()
export class EmployeePickerRepository {
  /** `branch_ids` = 'all' for every branch. Ordered by `name_mm`, then employee id, then branch id. */
  async assignedOn(
    db: Tx,
    key: { readonly branch_ids: 'all' | readonly string[]; readonly date: string },
  ): Promise<PickableRow[]> {
    const day = new Date(`${key.date}T00:00:00Z`);
    const rows = await db.employee_branches.findMany({
      where: {
        ...(key.branch_ids === 'all' ? {} : { branch_id: { in: [...key.branch_ids] } }),
        effective_from: { lte: day },
        OR: [{ effective_to: null }, { effective_to: { gte: day } }],
      },
      orderBy: [{ employees: { name_mm: 'asc' } }, { employee_id: 'asc' }, { branch_id: 'asc' }],
      select: {
        employee_id: true,
        branch_id: true,
        employees: {
          select: { employee_code: true, name_mm: true, name_en: true, photo_url: true },
        },
      },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'EmployeePickerRepository.assignedOn').map((row) => ({
      employee_id: row.employee_id,
      branch_id: row.branch_id,
      ...row.employees,
    }));
  }

  /** Every branch each of the employees is assigned to on the date, in branch id order. */
  async branchesOf(
    db: Tx,
    employeeIds: readonly string[],
    date: string,
  ): Promise<Map<string, string[]>> {
    const day = new Date(`${date}T00:00:00Z`);
    const rows = await db.employee_branches.findMany({
      where: {
        employee_id: { in: [...employeeIds] },
        effective_from: { lte: day },
        OR: [{ effective_to: null }, { effective_to: { gte: day } }],
      },
      orderBy: [{ employee_id: 'asc' }, { branch_id: 'asc' }],
      select: { employee_id: true, branch_id: true },
      take: READ_ROW_CEILING + 1,
    });
    const byEmployee = new Map<string, string[]>();
    for (const row of assertWithinCeiling(rows, 'EmployeePickerRepository.branchesOf')) {
      byEmployee.set(row.employee_id, [...(byEmployee.get(row.employee_id) ?? []), row.branch_id]);
    }
    return byEmployee;
  }
}
