'use client';

import { ErrorState, Skeleton } from '@point/ui';

import { RoleEditor } from '../../../../../components/roles/RoleEditor';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useRoleAccess } from '../../../../../lib/roles/access';
import { usePermissions, useRole } from '../../../../../lib/roles/queries';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';

// /roles/<id> (add-role-permission-matrix design D9 · AD-STATE-01 … 04 · AD-PERM-02 · task 8.7): the role (P1.RL.03) and
// the permission catalogue (P1.PERM.01) load together, and the editor shows when both have answered. Without a `role.*`
// code the forbidden page and no request; a 403 / 404 of the role is the page's state; a failed load shows the error
// state with Retry and the error id; the skeleton shows while loading.

function RoleLoader({ id }: Readonly<{ id: string }>) {
  const access = useRoleAccess();
  const role = useRole(id);
  const permissions = usePermissions();
  const error = role.data === undefined ? role.error : permissions.error;
  if (role.data !== undefined && permissions.data !== undefined) {
    return (
      <RoleEditor
        key={role.data.updated_at}
        role={role.data}
        permissions={permissions.data}
        access={access}
      />
    );
  }
  if (error !== null && (role.data === undefined || permissions.data === undefined)) {
    const { code, request_id } = screenProblem(error);
    return (
      <MainQueryState error={error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => {
            void role.refetch();
            void permissions.refetch();
          }}
        />
      </MainQueryState>
    );
  }
  return (
    <div data-testid="role-skeleton">
      <Skeleton shape="row" count={3} />
    </div>
  );
}

export function RoleScreen({ id }: Readonly<{ id: string }>) {
  const access = useRoleAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <RoleLoader id={id} />;
}
