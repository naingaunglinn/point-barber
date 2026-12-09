'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  ErrorCode,
  type PermissionDto,
  type Problem,
  type RoleDto,
  RoleStatus,
  localized,
} from '@point/shared';
import { ActionMenu, Button, DataText, FormAlert, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { ROLE_CODES, type RoleAccess } from '../../lib/roles/access';
import { useSetRolePermissions } from '../../lib/roles/queries';
import { ArchiveRoleDialog } from './ArchiveRoleDialog';
import { RoleMatrix } from './RoleMatrix';

// The role editor (add-role-permission-matrix spec "The role editor is a matrix of modules …", "The matrix shows each
// row's level, the Company admin badge …", "A viewer without the right to write sees the matrix read-only" · AD-PERM-02 /
// 03 / 07 · P1.RL.05 · design D9 · task 8.6 – 8.9). The names and the description are text; the ticks are a `Set` the
// page owns, so a refused save keeps them. *Save* (company-scope `role.update`, an active role) is disabled until the
// set differs from the stored one and sends the whole set once with `PUT /v1/roles/{id}/permissions`; a 409 `last_admin`
// shows `roles.error.lastAdminPermissions` in a banner and enables *Save* again. The badge *Company admin* on the Roles
// row shows while all five role codes are ticked. Without the code, or on an archived role (banner `roles.archivedNote`),
// the same matrix is read-only: no *Save*, no *Select all*, no *Archive*.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((code) => b.has(code));

export interface RoleEditorProps {
  readonly role: RoleDto;
  readonly permissions: readonly PermissionDto[];
  readonly access: Pick<RoleAccess, 'update' | 'archive'>;
}

export function RoleEditor({ role, permissions, access }: RoleEditorProps) {
  const t = useTranslations('roles');
  const tCommon = useTranslations('common');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  // The set the server holds: the role's, then the one a save answered (the screen remounts the editor when the role
  // reloads with a new `updated_at`).
  const [stored, setStored] = useState<ReadonlySet<string>>(() => new Set(role.permission_codes));
  const [selected, setSelected] = useState<ReadonlySet<string>>(stored);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [archiving, setArchiving] = useState(false);
  const save = useSetRolePermissions(role.id);

  const archived = role.status === RoleStatus.INACTIVE;
  const editable = access.update && !archived;
  const dirty = !sameSet(selected, stored);
  const companyAdmin = ROLE_CODES.every((code) => selected.has(code));
  const description = localized(
    { description_mm: role.description_mm ?? '', description_en: role.description_en },
    'description',
    locale,
  );

  const submit = async () => {
    setRefusal(null);
    try {
      const saved = await save.mutateAsync({ permission_codes: [...selected].sort() });
      const next = new Set(saved.permission_codes);
      setStored(next);
      setSelected(next);
      toast.success(t('toast.saved'));
    } catch (error) {
      setRefusal(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };

  return (
    <div className="grid w-full gap-6" data-testid="role-editor">
      <title>{localized(role, 'name', locale)}</title>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-bold break-words">
            <DataText>{localized(role, 'name', locale)}</DataText>
          </h1>
          {description === '' ? null : (
            <p className="text-sm text-muted-foreground" data-testid="role-description">
              <DataText>{description}</DataText>
            </p>
          )}
        </div>
        {editable || access.archive ? (
          <div className="flex flex-wrap items-center gap-2">
            <ActionMenu
              actions={[
                {
                  label: t('action.archive'),
                  onPress: () => setArchiving(true),
                  allowed: access.archive && !archived,
                  destructive: true,
                  testId: 'role-archive',
                },
              ]}
              data-testid="role-menu"
            />
            {editable ? (
              <Button
                variant="primary"
                disabled={!dirty}
                loading={save.isPending}
                onClick={() => void submit()}
                data-testid="role-save"
              >
                {tCommon('action.save')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {archived ? (
        <p className="rounded-md border border-border p-3 text-sm" data-testid="role-archived-note">
          {t('archivedNote')}
        </p>
      ) : null}
      {refusal === null ? null : refusal.code === ErrorCode.LAST_ADMIN ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
          data-testid="role-last-admin"
        >
          {t('error.lastAdminPermissions')}
        </p>
      ) : (
        <FormAlert problem={refusal} data-testid="role-save-alert" />
      )}
      <RoleMatrix
        caption={t('title')}
        permissions={permissions}
        selected={selected}
        editable={editable}
        onChange={setSelected}
        {...(companyAdmin
          ? {
              badge: { module: 'role', label: t('badge.companyAdmin'), testId: 'role-admin-badge' },
            }
          : {})}
      />
      {archiving ? <ArchiveRoleDialog role={role} onClose={() => setArchiving(false)} /> : null}
    </div>
  );
}
