import { Injectable } from '@nestjs/common';
import {
  type EmployeeCreateBody,
  type EmployeeDto,
  ErrorCode,
  normalizeEmployeeMembers,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isEmployeeCodeTaken, isUserEmailTaken } from '../../../common/database/errors.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { zawgyiCheck } from '../../../common/http/zawgyi-check.js';
import { UserAccounts } from '../../../common/identity/user-accounts.js';
import { Audit, SiteContent } from '../../platform/index.js';
import { CurrentCompany } from '../company/current-company.js';
import { EmployeeCreateRepository } from '../repositories/employee-create.repository.js';
import { RoleAssignments } from '../roles/role-assignments.js';
import { EmployeeCodes } from './employee-codes.js';
import { EmployeeDirectory } from './employee-directory.js';
import { InviteMail } from './invite-mail.js';

export const EMPLOYEE_CREATE = 'employee.create';
export const EMPLOYEE_ROLE_ASSIGN = 'employee.role_assign';

// P1.EMP.02, the core (add-employee-management design D3 step 1 · D6): in ONE transaction the INVITED
// `users` row (through the port UserAccounts), the ACTIVE `employees` row and one open
// `employee_branches` row per `branch_ids` entry. Inserting rows nobody can reference yet takes no lock
// (D1). Order (D3): Zawgyi check → `empcode` lock and the next code when none is sent (3.3 · 3.4) → the
// user (a taken e-mail → 409, `context.field = "email"`) → the employee (a taken code → 409,
// `context.field = "employee_code"`). The branches are locked `FOR SHARE` before the user (3.5: an unknown
// id is 404, the same id twice is stored once), the roles follow the assignments (3.6), then the invite mail
// when `send_invite` is not false (3.7), and the website refresh comes last, once, when there are branches.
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
    private readonly codes: EmployeeCodes,
    private readonly roles: RoleAssignments,
    private readonly site: SiteContent,
    private readonly invite: InviteMail,
  ) {}

  create(body: EmployeeCreateBody): Promise<EmployeeDto> {
    const members = normalizeEmployeeMembers(body);
    // After the schema, before any lock or write: Zawgyi text answers zawgyi_text and stores nothing (3.4).
    zawgyiCheck({
      name_mm: body.name_mm,
      name_en: members.name_en,
      internal_notes: members.internal_notes,
    });
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const companyId = await this.company.id(tx);
      const branchIds = [...new Set(body.branch_ids ?? [])];
      const roleItems = body.role_assignments ?? [];
      // No code sent (absent or null): the next number of the company format, under the `empcode` lock (3.3).
      const code = body.employee_code ?? (await this.codes.next(tx, companyId));
      await this.lockBranches(tx, companyId, [
        ...branchIds,
        ...roleItems.flatMap((item) => item.branch_ids ?? []),
      ]);
      const userId = await this.createUser(tx, body.email, now);
      const id = uuidV7(now.getTime());
      try {
        await this.repository.insert(
          tx,
          {
            id,
            companyId,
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
      const roles = await this.roles.assign(tx, {
        companyId,
        employeeId: id,
        items: roleItems,
        now,
      });
      // The default sends the invite; `send_invite = false` queues nothing and leaves `invite_last_sent_at` NULL.
      if (body.send_invite !== false) {
        await this.invite.send(
          tx,
          { id: userId, email: body.email.toLowerCase(), ui_language: null },
          body.name_mm,
        );
      }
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
      for (const role of roles) {
        await this.audit.emit({
          action: EMPLOYEE_ROLE_ASSIGN,
          entity_type: 'employee_roles',
          entity_id: role.id,
          employee_id: id,
          branch_id: branchIds[0] ?? null,
          before: null,
          after: {
            employee_id: id,
            role_id: role.role_id,
            scope_type: role.scope_type,
            branch_ids: role.branch_ids,
          },
        });
      }
      // The create made assignments: the public barbers list may change (API-PUB-03), whatever `public_profile` is.
      if (branchIds.length > 0) await this.site.touch(tx, ['barbers']);
      return this.directory.detail(id);
    });
  }

  /** The branches locked `FOR SHARE` (a racing deactivation waits and counts the new row); a missing one is 404. */
  private async lockBranches(tx: Tx, companyId: string, ids: readonly string[]): Promise<void> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return;
    if ((await this.repository.lockBranchesShared(tx, companyId, unique)) < unique.length) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }
  }

  /** The INVITED user; a taken address (any status, any case) is the unique constraint's 409 (P1-RULE-01). */
  private async createUser(tx: Tx, email: string, now: Date): Promise<string> {
    try {
      return await this.accounts.createInvited(tx, {
        email,
        invitedBy: RequestContext.current()?.user_id ?? null,
        now,
      });
    } catch (error) {
      if (isUserEmailTaken(error)) {
        throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409, { context: { field: 'email' } });
      }
      throw error;
    }
  }
}
