'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  ErrorCode,
  ROLE_REASON_MAX,
  type RoleAssignmentDto,
  ScopeType,
  localized,
} from '@point/shared';
import { FormAlert, ReasonDialog, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { screenProblem } from '../../lib/pos/problem';
import { scopeBranchCodes, useRevokeRole } from '../../lib/roles/assignments';

// *Revoke* (add-role-permission-matrix spec "Revoking is asked first and the last-admin refusal shows in the dialog" ·
// AD-CONF-01 · AD-CONF-02 · AD-RSN-01 · P1.EMP.11b · design D9 · tasks 9.8 / 9.9): the consequence text names the
// person, the role and the scope ("only this role at this scope is removed; the other roles stay") and an optional
// *Reason* of at most 500 characters goes with the one `POST …/revoke`. A 409 `last_admin` shows
// `roles.error.lastAdminRevoke` inside the dialog and the row stays; on success the toast shows, the dialog closes
// and the tab's list moves the row to *History*.

export interface RevokeRoleDialogProps {
  readonly employeeId: string;
  /** The person's name as the page shows it. */
  readonly personName: string;
  readonly assignment: RoleAssignmentDto;
  /** The code of each branch id the page knows (the scope reads "B1, B3"). */
  readonly branchCodes: ReadonlyMap<string, string>;
  readonly onClose: () => void;
}

export function RevokeRoleDialog({
  employeeId,
  personName,
  assignment,
  branchCodes,
  onClose,
}: Readonly<RevokeRoleDialogProps>) {
  const t = useTranslations('roles');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const revoke = useRevokeRole(employeeId);
  const [refusal, setRefusal] = useState<unknown>(null);

  const scope =
    assignment.scope_type === ScopeType.COMPANY
      ? t('scope.company')
      : (scopeBranchCodes(assignment, branchCodes) ?? '');
  const confirm = async ({ note }: { note?: string | null }) => {
    setRefusal(null);
    const reason = note?.trim() ?? '';
    try {
      await revoke.mutateAsync({
        assignmentId: assignment.id,
        body: reason === '' ? {} : { reason },
      });
      toast.success(t('toast.revoked'));
      onClose();
    } catch (error) {
      setRefusal(error);
    }
  };

  const lastAdmin = refusal instanceof ApiProblem && refusal.problem.code === ErrorCode.LAST_ADMIN;
  let alert;
  if (lastAdmin) {
    alert = (
      <p
        role="alert"
        className="text-sm font-semibold text-destructive"
        data-testid="revoke-last-admin"
      >
        {t('error.lastAdminRevoke')}
      </p>
    );
  } else if (refusal !== null) {
    alert = <FormAlert problem={screenProblem(refusal)} data-testid="revoke-alert" />;
  }

  return (
    <ReasonDialog
      open
      title={t('revoke.title')}
      consequence={t('revoke.consequence', {
        name: personName,
        role: localized(assignment.role, 'name', locale),
        scope,
      })}
      source={{ type: 'free' }}
      note="optional"
      noteLabel={t('revoke.reason')}
      noteMaxLength={ROLE_REASON_MAX}
      confirmLabel={t('revoke.action')}
      cancelLabel="goBack"
      destructive
      alert={alert}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}
