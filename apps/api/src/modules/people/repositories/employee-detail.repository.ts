import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';

// The reads behind `GET /v1/employees/{id}` (add-employee-management design D6): the employee with its
// login, every branch assignment, every role assignment and the count of unrevoked sessions. Each is one
// query; the setting for `effective_show_own_earnings` is read by the service.

const USER = {
  id: true,
  email: true,
  status: true,
  ui_language: true,
  invited_at: true,
  invite_last_sent_at: true,
  activated_at: true,
  last_login_at: true,
  login_locked_until: true,
} as const;

const BRANCH = {
  id: true,
  code: true,
  name_mm: true,
  name_en: true,
  phone: true,
  status: true,
  is_public: true,
} as const;

@Injectable()
export class EmployeeDetailRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return TransactionScope.current()?.tx ?? this.prisma;
  }

  /** The employee and its user, or null for an id that is no employee. */
  employee(id: string) {
    return this.db.employees.findUnique({
      where: { id },
      select: {
        id: true,
        employee_code: true,
        name_mm: true,
        name_en: true,
        photo_url: true,
        phone: true,
        join_date: true,
        status: true,
        internal_notes: true,
        public_profile: true,
        public_specialty_mm: true,
        public_specialty_en: true,
        public_rating: true,
        show_own_earnings: true,
        created_at: true,
        updated_at: true,
        users: { select: USER },
      },
    });
  }

  /** Every assignment, ended ones too, oldest first. */
  assignments(employeeId: string) {
    return this.db.employee_branches.findMany({
      where: { employee_id: employeeId },
      select: {
        id: true,
        effective_from: true,
        effective_to: true,
        branches: { select: BRANCH },
      },
      orderBy: [{ effective_from: 'asc' }, { id: 'asc' }],
    });
  }

  /** Every role assignment, revoked ones too, oldest first, with the branches of a branch-scope one. */
  roles(employeeId: string) {
    return this.db.employee_roles.findMany({
      where: { employee_id: employeeId },
      select: {
        id: true,
        scope_type: true,
        assigned_at: true,
        revoked_at: true,
        roles: { select: { id: true, name_mm: true, name_en: true } },
        employee_role_branches: { select: { branch_id: true }, orderBy: { branch_id: 'asc' } },
      },
      orderBy: [{ assigned_at: 'asc' }, { id: 'asc' }],
    });
  }

  /** The sessions of the user that are not revoked. */
  sessionsCount(userId: string): Promise<number> {
    return this.db.user_sessions.count({ where: { user_id: userId, revoked_at: null } });
  }
}
