import { Injectable } from '@nestjs/common';
import { type SearchHit, localized, todayMmt } from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import type { EmployeeSearchPort } from '../../platform/index.js';
import { DisplayNames } from '../directory/display-names.js';
import { EmployeeListRepository } from '../repositories/employee-list.repository.js';
import { phoneSearchDigits } from './phone-search.js';

// The employees group of global search (add-global-search design D1 · task 5.1 · owner GS-A = A · D-SRC-01):
// the employees `GET /v1/employees` (P1.EMP.01) shows the caller for the same text — company scope: every
// employee; branch scope: an assignment active today at a branch of the scope — found by a part of the
// name or the code, or by phone digits (3 or more), of every status, in `name_mm` order then `id`. It is
// the list query of add-employee-management (`EmployeeListRepository.page`), asked for `limit` rows, so the
// two screens cannot disagree. A read: no table is written.
@Injectable()
export class EmployeeSearch implements EmployeeSearchPort {
  constructor(
    private readonly repository: EmployeeListRepository,
    private readonly names: DisplayNames,
    private readonly clock: Clock,
  ) {}

  async find(_db: Tx, q: string, reach: ReadScope, limit: number): Promise<SearchHit[]> {
    const phone = phoneSearchDigits(q);
    const [rows, locale] = await Promise.all([
      this.repository.page({
        scope: reach,
        today: todayMmt(this.clock.now()),
        sort: 'name_mm',
        take: limit,
        q,
        ...(phone === null ? {} : { phoneDigits: phone }),
      }),
      this.names.callerLocale(),
    ]);
    return rows.map((row) => ({
      id: row.id,
      type: 'employee',
      title: localized(row, 'name', locale),
      subtitle: row.employee_code,
      branch_id: null,
      link_path: `/employees/${row.id}`,
    }));
  }
}
