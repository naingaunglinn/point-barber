'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { isLocale } from '@point/i18n';
import { type RoleDto, RoleStatus, localized } from '@point/shared';
import {
  type DataTableColumn,
  DataTable,
  DataText,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  StatusBadge,
  Switch,
  useGuardedRouter,
} from '@point/ui';

import { NewRoleDialog } from '../../../../components/roles/NewRoleDialog';
import { screenProblem } from '../../../../lib/pos/problem';
import { ROLE_CODES, useRoleAccess } from '../../../../lib/roles/access';
import { useRoles } from '../../../../lib/roles/queries';
import { MainQueryState, RefusedPage } from '../../../../lib/session/main-query-state';
import { useMe } from '../../../../lib/session/use-me';

// /roles — Team › Roles (add-role-permission-matrix spec "Team › Roles lists the roles for those who may see them" ·
// AD-LIST-01 / 02 · AD-CMP-05 · AD-STATE-01 … 04 · design D9 · task 7.2 / 7.3): P1.RL.01 as a table on a laptop and one
// card per role on a phone — Name · Codes · People · Status. The status column follows AD-CMP-05: no badge for an
// ACTIVE role, a muted *Archived* badge for an archived one. `?archived=1` (the *Show archived* switch) adds the archived
// roles and stays in the address. A row opens the role's page. Without a `role.*` code the forbidden page, and no
// request is made. A failed first load shows the error state with Retry and the error id. *New role* (company-scope
// `role.create`) opens its dialog (task 7.4 / 7.5); the created role's editor opens.

const SKELETON_ROWS = 3;

function RoleList() {
  const t = useTranslations('roles');
  const tNav = useTranslations('team.nav');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const router = useGuardedRouter();
  const search = useSearchParams();
  const me = useMe().data;
  const access = useRoleAccess();
  const [archived, setArchived] = useState(search.get('archived') === '1');
  const [creating, setCreating] = useState(false);
  const roles = useRoles(archived);

  // `archived=1` in the address (AD-LIST-05); Back restores the switch.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete('archived');
    if (archived) params.set('archived', '1');
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [archived]);

  const nameOf = (role: RoleDto) => localized(role, 'name', locale);
  // The badge of a role that holds all five role codes (spec "the Company admin badge" · P1-RULE-12).
  const isCompanyAdmin = (role: RoleDto) =>
    ROLE_CODES.every((code) => role.permission_codes.includes(code));
  const nameCell = (role: RoleDto) => (
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-semibold" data-testid={`role-row-${role.name_en ?? role.name_mm}`}>
        <DataText>{nameOf(role)}</DataText>
      </span>
      {isCompanyAdmin(role) ? (
        <span
          className="rounded-sm border border-border px-1 text-xs text-muted-foreground"
          data-testid={`role-admin-badge-${role.name_en ?? role.name_mm}`}
        >
          {t('badge.companyAdmin')}
        </span>
      ) : null}
    </span>
  );
  const columns: readonly DataTableColumn<RoleDto>[] = [
    { key: 'name', header: t('list.column.name'), kind: 'custom', render: nameCell },
    {
      key: 'codes',
      header: t('list.column.codes'),
      kind: 'text',
      value: (role) => String(role.permission_codes.length),
    },
    {
      key: 'people',
      header: t('list.column.people'),
      kind: 'text',
      value: (role) => String(role.active_assignments),
    },
    {
      key: 'status',
      header: t('list.column.status'),
      kind: 'custom',
      render: (role) =>
        role.status === RoleStatus.INACTIVE ? (
          <StatusBadge table="roles" code={RoleStatus.INACTIVE} />
        ) : null,
    },
  ];

  const items = roles.data;
  let content;
  if (items === undefined && roles.error !== null) {
    const { code, request_id } = screenProblem(roles.error);
    content = (
      <MainQueryState error={roles.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => void roles.refetch()}
        />
      </MainQueryState>
    );
  } else if (items === undefined) {
    content = (
      <div data-testid="role-skeleton">
        <Skeleton shape="row" count={SKELETON_ROWS} />
      </div>
    );
  } else if (items.length === 0) {
    content = <EmptyState title={t('list.empty')} />;
  } else {
    content = (
      <DataTable
        columns={columns}
        rows={items}
        rowKey={(role) => role.id}
        card={(role) => ({
          fields: [
            nameCell(role),
            <span key="counts" className="text-sm text-muted-foreground">
              {[
                `${t('list.column.codes')}: ${role.permission_codes.length}`,
                `${t('list.column.people')}: ${role.active_assignments}`,
              ].join(' · ')}
            </span>,
          ],
        })}
        userId={me?.user.id ?? ''}
        storageKey="roles"
        loading={roles.isFetching && items.length === 0}
        onRowPress={(role) => router.push(`/roles/${role.id}`)}
      />
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="role-list">
      <title>{tNav('roles')}</title>
      <PageHeader
        title={tNav('roles')}
        primary={{
          label: t('list.new'),
          onPress: () => setCreating(true),
          allowed: access.create,
          testId: 'role-new',
        }}
        filterBar={
          <label className="flex min-h-11 w-fit items-center gap-3">
            <Switch
              checked={archived}
              onChange={setArchived}
              aria-label={t('list.showArchived')}
              data-testid="role-show-archived"
            />
            <span>{t('list.showArchived')}</span>
          </label>
        }
      />
      {content}
      {creating ? (
        <NewRoleDialog
          onClose={() => setCreating(false)}
          onCreated={(role) => {
            setCreating(false);
            router.push(`/roles/${role.id}`);
          }}
        />
      ) : null}
    </div>
  );
}

/** The page: without a role code the forbidden page, and no request is made. */
export function RolesScreen() {
  const access = useRoleAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <RoleList />;
}
