'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { z } from 'zod';

import { isLocale } from '@point/i18n';
import { ErrorCode, type Problem, type RoleDto, localized } from '@point/shared';
import { ConfirmDialog, FormAlert, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useArchiveRole } from '../../lib/roles/queries';

// The *Archive role* question (add-role-permission-matrix spec "A new role and an archive are asked for in dialogs" ·
// AD-CONF-02 · P1.RL.06 · design D9 · task 7.6 / 7.7): it asks first with `roles.archive.consequence`. A 409
// `role_in_use` shows `roles.archive.inUse` with the count of `context.active_assignments`, and a 409 `last_admin`
// shows `roles.error.lastAdminArchive`, both inside the dialog, which stays open and leaves the role unchanged. On
// success the toast shows, the dialog closes and the editor turns read-only (the role reloads as archived).

type Refusal = Pick<Problem, 'code' | 'request_id'> & { readonly context?: unknown };
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const inUseContext = z.object({ active_assignments: z.number().int() });

export interface ArchiveRoleDialogProps {
  readonly role: RoleDto;
  readonly onClose: () => void;
}

export function ArchiveRoleDialog({ role, onClose }: ArchiveRoleDialogProps) {
  const t = useTranslations('roles');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const archive = useArchiveRole(role.id);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const confirm = async () => {
    setRefusal(null);
    try {
      await archive.mutateAsync(undefined);
      toast.success(t('toast.archived'));
      onClose();
    } catch (error) {
      setRefusal(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };

  const inUse =
    refusal?.code === ErrorCode.ROLE_IN_USE ? inUseContext.safeParse(refusal.context) : null;
  let message;
  if (inUse?.success === true) {
    message = (
      <p data-testid="role-archive-refusal">
        {t('archive.inUse', { count: inUse.data.active_assignments })}
      </p>
    );
  } else if (refusal?.code === ErrorCode.LAST_ADMIN) {
    message = <p data-testid="role-archive-refusal">{t('error.lastAdminArchive')}</p>;
  } else if (refusal !== null) {
    message = <FormAlert problem={refusal} data-testid="role-archive-alert" />;
  }

  return (
    <ConfirmDialog
      open
      title={t('archive.title')}
      consequence={t('archive.consequence', { name: localized(role, 'name', locale) })}
      confirmLabel={t('action.archive')}
      destructive
      onConfirm={confirm}
      onCancel={onClose}
    >
      {message}
    </ConfirmDialog>
  );
}
