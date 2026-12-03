'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { isLocale } from '@point/i18n';
import {
  type EmployeeSelfViewDto,
  ScopeType,
  UiLanguage,
  localized,
  todayMmt,
} from '@point/shared';
import {
  DataText,
  DateText,
  ErrorState,
  PageHeader,
  Skeleton,
  StatusBadge,
  useNow,
} from '@point/ui';

import { activeBranchIds } from '../../../../lib/employees/assignments';
import { useEmployee } from '../../../../lib/employees/queries';
import { screenProblem } from '../../../../lib/pos/problem';
import { MainQueryState } from '../../../../lib/session/main-query-state';
import { useMe } from '../../../../lib/session/use-me';

// /profile — the signed-in user's own profile (add-employee-management spec "The top-bar name opens the
// signed-in user's own profile page" · AD-NAV-07 v1.8 · P1.EMP.03 · owner EM5 · task 9.2): it needs no
// permission and shows the user's own `Employee` from `GET /v1/employees/{own id}` — the self view, which
// has no `internal_notes` and no raw earnings flag — as text: name alone (no avatar, AD-VIS-12), code, name in
// the current language, phone, join date, status, login e-mail, the branches of the assignments active today,
// the roles with their scope, the language saved on the account and the link *My devices*. There is no Save
// button and no editable field; the language is changed with the switch of the bar (`PATCH /v1/me`).

const LIST_SEPARATOR = ', ';
const NOTHING = '–';

function Field({
  label,
  testId,
  children,
}: Readonly<{ label: string; testId: string; children: ReactNode }>) {
  return (
    <div className="grid gap-0.5" data-testid={testId}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

function Profile({ employee }: Readonly<{ employee: EmployeeSelfViewDto }>) {
  const t = useTranslations('profile');
  const tEmployee = useTranslations('employee');
  const tLanguage = useTranslations('common.bilingual');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const me = useMe().data;
  const today = todayMmt(useNow());
  const name = localized(employee, 'name', locale);
  const codeOf = (branchId: string) =>
    me?.branches_in_scope.find((branch) => branch.id === branchId)?.code;
  const branches = employee.branches
    .filter((assignment) => activeBranchIds([assignment], today).length > 0)
    .map((assignment) => assignment.branch.code);
  const scopeText = (assignment: EmployeeSelfViewDto['roles'][number]) =>
    assignment.scope_type === ScopeType.COMPANY
      ? t('scope.company')
      : t('scope.branches', {
          codes: assignment.branch_ids
            .map(codeOf)
            .filter((code) => code !== undefined)
            .join(LIST_SEPARATOR),
        });
  const roleText = (assignment: EmployeeSelfViewDto['roles'][number]) =>
    `${localized(assignment.role, 'name', locale)} (${scopeText(assignment)})`;
  const roles = employee.roles.filter((assignment) => assignment.revoked_at === null);
  const language =
    employee.user.ui_language === null
      ? locale
      : employee.user.ui_language === UiLanguage.MY
        ? 'my'
        : 'en';
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="profile">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      <p className="text-xl font-semibold" data-testid="profile-name">
        <DataText>{name}</DataText>
      </p>
      <dl className="grid gap-4 sm:grid-cols-2">
        <Field label={tEmployee('field.code')} testId="profile-code">
          <DataText>{employee.employee_code}</DataText>
        </Field>
        <Field label={tEmployee('field.phone')} testId="profile-phone">
          {employee.phone === null ? NOTHING : <DataText>{employee.phone}</DataText>}
        </Field>
        <Field label={tEmployee('field.joinDate')} testId="profile-join-date">
          {employee.join_date === null ? NOTHING : <DateText value={employee.join_date} />}
        </Field>
        <Field label={tEmployee('list.column.status')} testId="profile-status">
          <StatusBadge table="employees" code={employee.status} />
        </Field>
        <Field label={tEmployee('field.email')} testId="profile-email">
          <DataText>{employee.user.email}</DataText>
        </Field>
        <Field label={tEmployee('list.column.branches')} testId="profile-branches">
          {branches.length === 0 ? NOTHING : branches.join(LIST_SEPARATOR)}
        </Field>
        <Field label={tEmployee('list.column.roles')} testId="profile-roles">
          {roles.length === 0 ? (
            NOTHING
          ) : (
            <ul className="grid gap-0.5">
              {roles.map((assignment) => (
                <li key={assignment.id}>
                  <DataText>{roleText(assignment)}</DataText>
                </li>
              ))}
            </ul>
          )}
        </Field>
        <Field label={t('field.language')} testId="profile-language">
          {tLanguage(language === 'my' ? 'mm' : 'en')}
        </Field>
      </dl>
      <Link
        href="/me/devices"
        className="w-fit font-semibold text-primary underline"
        data-testid="profile-devices-link"
      >
        {t('devicesLink')}
      </Link>
    </div>
  );
}

/** The page: needs no permission; it reads the signed-in user's own employee. */
export function ProfileScreen() {
  const me = useMe().data;
  const employee = useEmployee(me?.employee.id ?? '');
  if (me === undefined) return null;
  if (employee.data === undefined && employee.isError) {
    const { code, request_id } = screenProblem(employee.error);
    return (
      <MainQueryState error={employee.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => employee.refetch()}
        />
      </MainQueryState>
    );
  }
  if (employee.data === undefined) {
    return (
      <div aria-busy="true" data-testid="profile-loading">
        <Skeleton shape="row" count={6} />
      </div>
    );
  }
  return <Profile employee={employee.data} />;
}
