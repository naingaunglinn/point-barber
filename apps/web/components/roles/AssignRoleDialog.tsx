'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import { BranchStatus, ErrorCode, ScopeType, localized } from '@point/shared';
import {
  Button,
  CheckboxGroup,
  ChoiceGroup,
  Dialog,
  EmptyState,
  FormAlert,
  Skeleton,
  toast,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { screenProblem } from '../../lib/pos/problem';
import { useAssignRole, useReloadRoles } from '../../lib/roles/assignments';
import { type GivableScope, givableScope, isGivable } from '../../lib/roles/give-check';
import { useRoles } from '../../lib/roles/queries';
import { useGrantsMe } from '../../lib/session/grants';

// *Assign role* (add-role-permission-matrix spec "The assignment dialog offers only what the caller may give" ·
// AD-PERM-02 · AD-PERM-04 · AD-PERM-07 · P1.EMP.11 · P1-RULE-12 · design D3 / D9 · tasks 9.6 / 9.7): *Role* lists the
// non-archived roles the employee does not hold and the caller can give — the client's copy of the union check over
// the `/me` grants and each role's codes (lib/roles/give-check.ts). *Scope* offers *Whole company* only where the
// caller may give it; the branch boxes list only the active branches the caller's `role.assign` and every code of the
// chosen role cover, none ticked, and *Assign* waits for a tick. The API check stays and decides: a 403 shows
// `roles.assign.forbidden` with the dialog open (the grants were fetched before they changed), a 409
// `already_exists` reloads the tab and closes without an error.

type ScopeChoice = 'company' | 'branches';

export interface AssignRoleDialogProps {
  readonly employeeId: string;
  /** The ids of the roles the employee holds now (unrevoked assignments): not offered again. */
  readonly heldRoleIds: readonly string[];
  readonly onClose: () => void;
}

export function AssignRoleDialog({
  employeeId,
  heldRoleIds,
  onClose,
}: Readonly<AssignRoleDialogProps>) {
  const t = useTranslations('roles');
  const tAction = useTranslations('common.action');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const me = useGrantsMe();
  const roles = useRoles(false);
  const assign = useAssignRole(employeeId);
  const reload = useReloadRoles(employeeId);
  const [roleId, setRoleId] = useState<string | null>(null);
  const [scopeChoice, setScopeChoice] = useState<ScopeChoice | null>(null);
  const [ticked, setTicked] = useState<readonly string[]>([]);

  const branches = me.branches_in_scope.filter((branch) => branch.status === BranchStatus.ACTIVE);
  const offered = (roles.data ?? [])
    .filter((role) => !heldRoleIds.includes(role.id))
    .map((role) => ({ role, scope: givableScope(me.grants, role.permission_codes, branches) }))
    .filter(({ scope }) => isGivable(scope));
  const chosen = offered.find(({ role }) => role.id === roleId) ?? null;
  const scope: GivableScope = chosen?.scope ?? { company: false, branchIds: [] };
  const available: ScopeChoice[] = [
    ...(scope.company ? (['company'] as const) : []),
    ...(scope.branchIds.length > 0 ? (['branches'] as const) : []),
  ];
  const effective: ScopeChoice | null =
    scopeChoice !== null && available.includes(scopeChoice) ? scopeChoice : (available[0] ?? null);
  const branchOptions = branches
    .filter((branch) => scope.branchIds.includes(branch.id))
    .map((branch) => ({
      value: branch.id,
      label: `${branch.code} · ${localized(branch, 'name', locale)}`,
      testId: `assign-branch-${branch.id}`,
    }));
  const selected = ticked.filter((id) => scope.branchIds.includes(id));
  const ready =
    chosen !== null &&
    (effective === 'company' || (effective === 'branches' && selected.length > 0));

  const refusal = assign.error instanceof ApiProblem ? assign.error.problem.code : null;
  const forbidden = refusal === ErrorCode.FORBIDDEN;

  const submit = async () => {
    if (chosen === null || effective === null) return;
    try {
      await assign.mutateAsync(
        effective === 'company'
          ? { role_id: chosen.role.id, scope_type: ScopeType.COMPANY }
          : { role_id: chosen.role.id, scope_type: ScopeType.BRANCHES, branch_ids: selected },
      );
      toast.success(t('toast.assigned'));
      onClose();
    } catch (error) {
      // A 409 means someone gave it first: the tab is read again and the dialog closes with no error. Any other
      // refusal stays in `assign.error` and shows below.
      if (error instanceof ApiProblem && error.problem.code === ErrorCode.ALREADY_EXISTS) {
        await reload();
        onClose();
      }
    }
  };

  let body;
  if (roles.data === undefined) {
    body = <Skeleton shape="row" count={3} />;
  } else if (offered.length === 0) {
    body = <EmptyState title={t('assign.noRoles')} />;
  } else {
    body = (
      <div className="grid gap-4" data-testid="assign-role-form">
        <ChoiceGroup
          label={t('assign.role')}
          required
          value={roleId}
          onChange={(value) => {
            setRoleId(value);
            assign.reset();
          }}
          options={offered.map(({ role }) => ({
            value: role.id,
            label: localized(role, 'name', locale),
            testId: `assign-role-${role.id}`,
          }))}
          data-testid="assign-role-select"
        />
        {chosen === null ? null : (
          <>
            <ChoiceGroup
              label={t('assign.scopeLabel')}
              value={effective}
              onChange={setScopeChoice}
              options={available.map((choice) => ({
                value: choice,
                label: t(choice === 'company' ? 'assign.scope.company' : 'assign.scope.branches'),
                testId: `assign-scope-${choice}`,
              }))}
              data-testid="assign-scope"
            />
            {effective === 'branches' ? (
              <CheckboxGroup
                label={t('assign.branches')}
                options={branchOptions}
                values={selected}
                onChange={setTicked}
                data-testid="assign-branches"
              />
            ) : null}
            <p className="text-sm text-muted-foreground" data-testid="assign-hint">
              {t('assign.hint')}
            </p>
          </>
        )}
        {forbidden ? (
          <p
            role="alert"
            className="text-sm font-semibold text-destructive"
            data-testid="assign-forbidden"
          >
            {t('assign.forbidden')}
          </p>
        ) : null}
        {assign.error !== null && !forbidden && refusal !== ErrorCode.ALREADY_EXISTS ? (
          <FormAlert problem={screenProblem(assign.error)} data-testid="assign-alert" />
        ) : null}
      </div>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('assign.title')}
      footer={
        <>
          <Button onClick={onClose}>{tAction('cancel')}</Button>
          <Button
            variant="primary"
            disabled={!ready}
            loading={assign.isPending}
            onClick={submit}
            data-testid="assign-submit"
          >
            {t('assign.submit')}
          </Button>
        </>
      }
    >
      {body}
    </Dialog>
  );
}
