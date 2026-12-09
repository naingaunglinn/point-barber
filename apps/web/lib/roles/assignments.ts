'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  type RoleAssignBody,
  type RoleAssignmentDto,
  type RoleRevokeBody,
  ScopeType,
} from '@point/shared';

import { api } from '../api/client';
import { employeeKeys } from '../employees/employees.keys';
import { ME_QUERY_KEY, useMe } from '../session/use-me';

// The role assignments of one employee (add-role-permission-matrix design D2 / D9 · P1.EMP.10 / 11 / 11b): the
// list with its history, the assignment and the revoke. Nothing is optimistic (CG-UI-08): a write puts the
// employee's role list and record in order again, and `['me']` when the person is the signed-in user (their
// own grants changed — D-ROLE-06). A role write of someone else reaches them on their next request.

/** P1.EMP.10 — every assignment of the employee, newest first, the revoked ones included. */
export function useEmployeeRoles(employeeId: string) {
  return useQuery({
    queryKey: employeeKeys.roles(employeeId),
    queryFn: async () =>
      (await api<{ items: RoleAssignmentDto[] }>(`/employees/${employeeId}/roles`)).items,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    retry: false,
  });
}

/** What a write puts in order again: the list, the record and, for the signed-in user, the grants. */
function useRefresh(employeeId: string): () => Promise<unknown> {
  const client = useQueryClient();
  const me = useMe().data;
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: employeeKeys.roles(employeeId) }),
      client.invalidateQueries({ queryKey: employeeKeys.detail(employeeId) }),
      client.invalidateQueries({ queryKey: employeeKeys.lists }),
      me?.employee.id === employeeId
        ? client.invalidateQueries({ queryKey: ME_QUERY_KEY })
        : undefined,
    ]);
}

/** P1.EMP.11 — 201 with the new assignment. */
export function useAssignRole(employeeId: string) {
  const refresh = useRefresh(employeeId);
  return useMutation({
    mutationFn: (body: RoleAssignBody) =>
      api<RoleAssignmentDto>(`/employees/${employeeId}/roles`, { method: 'POST', body }),
    onSuccess: refresh,
  });
}

/** P1.EMP.11b — 200 with the assignment and its `revoked_at`; only this assignment ends (D-ROLE-06). */
export function useRevokeRole(employeeId: string) {
  const refresh = useRefresh(employeeId);
  return useMutation({
    mutationFn: ({ assignmentId, body }: { assignmentId: string; body: RoleRevokeBody }) =>
      api<RoleAssignmentDto>(`/employees/${employeeId}/roles/${assignmentId}/revoke`, {
        method: 'POST',
        body,
      }),
    onSuccess: refresh,
  });
}

/** The reload a 409 `already_exists` asks for: the tab's list is read again, with no error shown. */
export function useReloadRoles(employeeId: string): () => Promise<unknown> {
  return useRefresh(employeeId);
}

/** The scope of an assignment as text: `roles.scope.company`'s word is the caller's; here the branch codes. */
export function scopeBranchCodes(
  assignment: Pick<RoleAssignmentDto, 'scope_type' | 'branch_ids'>,
  codeOf: ReadonlyMap<string, string>,
): string | null {
  if (assignment.scope_type === ScopeType.COMPANY) return null;
  return assignment.branch_ids
    .map((id) => codeOf.get(id))
    .filter((code): code is string => code !== undefined)
    .join(', ');
}

/** The roles the employee holds now: the unrevoked assignments. */
export const activeAssignments = (items: readonly RoleAssignmentDto[]): RoleAssignmentDto[] =>
  items.filter((item) => item.revoked_at === null);
