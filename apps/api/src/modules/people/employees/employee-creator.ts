import { Injectable } from '@nestjs/common';
import {
  type EmployeeCreateBody,
  type EmployeeDto,
  ErrorCode,
  normalizeEmployeeMembers,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isEmployeeCodeTaken } from '../../../common/database/errors.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { UserAccounts } from '../../../common/identity/user-accounts.js';
import { Audit } from '../../platform/index.js';
import { CurrentCompany } from '../company/current-company.js';
import { EmployeeCreateRepository } from '../repositories/employee-create.repository.js';
import { EmployeeDirectory } from './employee-directory.js';

export const EMPLOYEE_CREATE = 'employee.create';

// P1.EMP.02, the core (add-employee-management design D3 step 1 · D6): in ONE transaction the INVITED
// `users` row (through the port UserAccounts), the ACTIVE `employees` row and one open
// `employee_branches` row per `branch_ids` entry. Inserting rows nobody can reference yet takes no lock
// (D1). The rest of the create arrives with later tasks: the next code (3.3), the Zawgyi check (3.4),
// the branch `FOR SHARE` and the website refresh (3.5), roles (3.6) and the invite mail (3.7).
@Injectable()
export class EmployeeCreator {
  constructor(
    private readonly repository: EmployeeCreateRepository,
    private readonly runner: TransactionRunner,
    private readonly audit: Audit,
    private readonly accounts: UserAccounts,
    private readonly company: CurrentCompany,
    private readonly directory: EmployeeDirectory,
    private readonly clock: Clock,
  ) {}

  create(body: EmployeeCreateBody): Promise<EmployeeDto> {
    const code = body.employee_code;
    // Task 3.3 builds `EmployeeCodes.next`; until then a create names its code.
    if (code === undefined || code === null) {
      throw new Error('not built yet: add-employee-management task 3.3 (the next employee code)');
    }
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const members = normalizeEmployeeMembers(body);
      const branchIds = body.branch_ids ?? [];
      const userId = await this.accounts.createInvited(tx, {
        email: body.email,
        invitedBy: RequestContext.current()?.user_id ?? null,
        now,
      });
      const id = uuidV7(now.getTime());
      try {
        await this.repository.insert(
          tx,
          {
            id,
            companyId: await this.company.id(tx),
            userId,
            code,
            nameMm: body.name_mm,
            nameEn: members.name_en,
            phone: members.phone,
            joinDate: members.join_date,
            internalNotes: members.internal_notes,
          },
          now,
        );
      } catch (error) {
        // A code the company already has: the unique index decides (409, `context.field`).
        if (isEmployeeCodeTaken(error)) {
          throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409, {
            context: { field: 'employee_code' },
          });
        }
        throw error;
      }
      await this.repository.insertAssignments(
        tx,
        id,
        branchIds.map((branchId) => ({ id: uuidV7(now.getTime()), branchId })),
        todayMmt(now),
        now,
      );
      await this.audit.emit({
        action: EMPLOYEE_CREATE,
        entity_type: 'employees',
        entity_id: id,
        employee_id: id,
        // The employee's first branch: the primary-branch lookup would run before it can see the rows (D11).
        branch_id: branchIds[0] ?? null,
        before: null,
        after: {
          employee_code: code,
          name_mm: body.name_mm,
          name_en: members.name_en ?? null,
          phone: members.phone ?? null,
          join_date: members.join_date ?? null,
          internal_notes: members.internal_notes ?? null,
          branch_ids: branchIds,
        },
      });
      return this.directory.detail(id);
    });
  }
}
