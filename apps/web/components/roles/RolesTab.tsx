'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import { type RoleAssignmentDto, ScopeType, localized } from '@point/shared';
import { Button, DataText, DateText, EmptyState, ErrorState, Skeleton } from '@point/ui';

import type { EmployeeTabProps } from '../../lib/employees/registry';
import { screenProblem } from '../../lib/pos/problem';
import { activeAssignments, scopeBranchCodes, useEmployeeRoles } from '../../lib/roles/assignments';
import { canRevokeAssignment } from '../../lib/roles/give-check';
import { useCan, useGrantsMe } from '../../lib/session/grants';
import { AssignRoleDialog } from './AssignRoleDialog';
import { RevokeRoleDialog } from './RevokeRoleDialog';

// The *Roles* tab of the employee page (add-role-permission-matrix spec "The employee page has a Roles tab with one
// row per assignment" · AD-EMP-02 · D-ROLE-05 / 06 · AD-PERM-02 · P1.EMP.10 · design D9 · tasks 9.1 / 9.2): one row per
// unrevoked assignment — role name, scope (*Company*, or the branch codes), the assigned date — with *Revoke* only
// where the caller's `role.assign` covers the assignment's own scope (hide, not disable), the revoked ones muted under
// *History* with their revoked date, and *Assign role* for a `role.assign` holder. The tab is registered in
// lib/employees/employee-tabs.tsx; the API decides every request.

const SEPARATOR = ' · ';

function Row({
  assignment,
  scope,
  muted,
  onRevoke,
}: Readonly<{
  assignment: RoleAssignmentDto;
  scope: string;
  muted: boolean;
  onRevoke?: () => void;
}>) {
  const t = useTranslations('roles');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const dateLabel = muted ? t('revokedOn') : t('assign.assignedOn');
  const date =
    muted && assignment.revoked_at !== null ? assignment.revoked_at : assignment.assigned_at;
  return (
    <li
      className={`flex flex-wrap items-center justify-between gap-2 py-3 ${muted ? 'text-muted-foreground' : ''}`}
      data-testid={`role-assignment-${assignment.id}`}
    >
      <span className="grid gap-0.5">
        <span className={muted ? '' : 'font-semibold'}>
          <DataText>{localized(assignment.role, 'name', locale)}</DataText>
          {SEPARATOR}
          {scope}
        </span>
        <span className="text-sm">
          {dateLabel}
          {SEPARATOR}
          <DateText value={date} />
        </span>
      </span>
      {onRevoke === undefined ? null : (
        <Button onClick={onRevoke} data-testid={`role-revoke-${assignment.id}`}>
          {t('revoke.action')}
        </Button>
      )}
    </li>
  );
}

export function RolesTab({ employee }: EmployeeTabProps) {
  const t = useTranslations('roles');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const can = useCan();
  const me = useGrantsMe();
  const roles = useEmployeeRoles(employee.id);
  const [assigning, setAssigning] = useState(false);
  const [revoking, setRevoking] = useState<RoleAssignmentDto | null>(null);

  if (roles.data === undefined) {
    if (roles.isError) {
      const { code, request_id } = screenProblem(roles.error);
      return (
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => roles.refetch()}
        />
      );
    }
    return (
      <div aria-busy="true" data-testid="employee-roles-loading">
        <Skeleton shape="row" count={3} />
      </div>
    );
  }

  // The codes the page knows: the caller's read scope and the employee's own assignments.
  const codes = new Map<string, string>([
    ...me.branches_in_scope.map((branch) => [branch.id, branch.code] as const),
    ...employee.branches.map(({ branch }) => [branch.id, branch.code] as const),
  ]);
  const scopeOf = (assignment: RoleAssignmentDto) =>
    assignment.scope_type === ScopeType.COMPANY
      ? t('scope.company')
      : (scopeBranchCodes(assignment, codes) ?? '');
  const held = activeAssignments(roles.data);
  const history = roles.data.filter((assignment) => assignment.revoked_at !== null);
  const personName = localized(employee, 'name', locale);

  return (
    <div className="grid gap-6" data-testid="employee-roles">
      {held.length === 0 ? (
        <EmptyState title={t('tab.empty')} />
      ) : (
        <ul className="divide-y divide-border">
          {held.map((assignment) => (
            <Row
              key={assignment.id}
              assignment={assignment}
              scope={scopeOf(assignment)}
              muted={false}
              {...(canRevokeAssignment(me.grants, assignment)
                ? { onRevoke: () => setRevoking(assignment) }
                : {})}
            />
          ))}
        </ul>
      )}
      {can('role.assign') ? (
        <div>
          <Button variant="primary" onClick={() => setAssigning(true)} data-testid="role-assign">
            {t('assign.title')}
          </Button>
        </div>
      ) : null}
      {history.length === 0 ? null : (
        <section className="grid gap-2" data-testid="role-history">
          <h2 className="text-base font-semibold">{t('history')}</h2>
          <ul className="divide-y divide-border">
            {history.map((assignment) => (
              <Row key={assignment.id} assignment={assignment} scope={scopeOf(assignment)} muted />
            ))}
          </ul>
        </section>
      )}
      {assigning ? (
        <AssignRoleDialog
          employeeId={employee.id}
          heldRoleIds={held.map((assignment) => assignment.role.id)}
          onClose={() => setAssigning(false)}
        />
      ) : null}
      {revoking === null ? null : (
        <RevokeRoleDialog
          employeeId={employee.id}
          personName={personName}
          assignment={revoking}
          branchCodes={codes}
          onClose={() => setRevoking(null)}
        />
      )}
    </div>
  );
}
