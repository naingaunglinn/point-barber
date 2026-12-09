'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import { isLocale } from '@point/i18n';
import { type EmployeeListItem, EmployeeStatus, UserStatus, localized } from '@point/shared';
import {
  type CardFields,
  Button,
  DataTable,
  type DataTableColumn,
  DataText,
  EmptyState,
  ErrorState,
  FilterBar,
  type FilterValue,
  PageHeader,
  Pagination,
  StatusBadge,
  filterFromSearch,
  useGuardedRouter,
} from '@point/ui';

import { RoleFilter } from '../../../../components/roles/RoleFilter';
import { useEmployeeAccess } from '../../../../lib/employees/access';
import { useEmployees } from '../../../../lib/employees/queries';
import { screenProblem } from '../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../lib/session/main-query-state';
import { useMe } from '../../../../lib/session/use-me';

// /employees — Team › Employees (add-employee-management spec "The employee list is a table on a laptop and
// cards on a phone with search, filters and paging" · AD-EMP-01 · AD-LIST-01 / 02 / 05 / 06 · AD-STATE-01 … 04 ·
// AD-CMP-05 · AD-VIS-12 · AD-L10N-03 · design D8 / D12 · task 9.4): P1.EMP.01 with the search box ("Name, phone
// or code", sent 300 ms after the last key), a branch choice among the caller's scope, the employee-status chips
// and the login-status chips, all kept in the address so Back restores them. From 768 px a table — Name · Code ·
// Branches · Roles · Login · Status — below it one card per person; 25 rows at a time. A row opens the
// employee's page. *New employee* only with `employee.create`. There is no photo (AD-VIS-12): the name alone.
// Without an employee code the forbidden page. A failed first load shows the error state with Retry. The
// role select (`role_id`, from the role list) is add-role-permission-matrix's (components/roles/RoleFilter).

const STATUS_CODES = [
  EmployeeStatus.ACTIVE,
  EmployeeStatus.INACTIVE,
  EmployeeStatus.RESIGNED,
  EmployeeStatus.TERMINATED,
];
const LOGIN_STATUS_CODES = [UserStatus.INVITED, UserStatus.ACTIVE, UserStatus.DISABLED] as const;
const LOGIN_STATUS_NAMES = { 0: 'DISABLED', 1: 'ACTIVE', 2: 'INVITED' } as const;
const SEARCH_DELAY_MS = 300;
const LIST_SEPARATOR = ', ';
const NOTHING = '–';

/** A card: 1 to 4 fields (AD-LIST-02). */
function cardFields(name: ReactNode, rest: readonly ReactNode[]): CardFields {
  const [second, third, fourth] = rest;
  if (second === undefined) return [name];
  if (third === undefined) return [name, second];
  if (fourth === undefined) return [name, second, third];
  return [name, second, third, fourth];
}

/** The login status of the address: one of the three codes, else none. */
function loginStatusOf(text: string | null): number | undefined {
  return LOGIN_STATUS_CODES.find((code) => String(code) === text);
}

function EmployeeList() {
  const t = useTranslations('employee');
  const tNav = useTranslations('team.nav');
  const tLogin = useTranslations('status.users');
  const tBranch = useTranslations('common.branch');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const router = useGuardedRouter();
  const search = useSearchParams();
  const access = useEmployeeAccess();
  const me = useMe().data;
  const [filter, setFilter] = useState<FilterValue>(() => {
    const { q, status } = filterFromSearch(new URLSearchParams(search.toString()));
    return { ...(q === undefined ? {} : { q }), ...(status === undefined ? {} : { status }) };
  });
  const [branchId, setBranchId] = useState(search.get('branch_id') ?? '');
  const [loginStatus, setLoginStatus] = useState(() => loginStatusOf(search.get('login_status')));
  const [roleId, setRoleId] = useState(search.get('role_id') ?? '');
  const [q, setQ] = useState(filter.q ?? '');

  // The request follows the box 300 ms after the last key.
  useEffect(() => {
    const timer = setTimeout(() => setQ(filter.q ?? ''), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [filter.q]);

  // `branch_id` and `login_status` in the address next to the filter bar's own members (AD-LIST-05).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete('branch_id');
    params.delete('login_status');
    params.delete('role_id');
    if (branchId !== '') params.set('branch_id', branchId);
    if (loginStatus !== undefined) params.set('login_status', String(loginStatus));
    if (roleId !== '') params.set('role_id', roleId);
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [branchId, loginStatus, roleId]);

  const list = useEmployees({
    q,
    branchId: branchId === '' ? undefined : branchId,
    status: filter.status ?? [],
    loginStatus,
    roleId: roleId === '' ? undefined : roleId,
  });

  // "Clear all" of the filter bar answers an empty value: it clears the two filters of this screen as well.
  const change = (next: FilterValue) => {
    if (Object.keys(next).length === 0) {
      setBranchId('');
      setLoginStatus(undefined);
      setRoleId('');
    }
    setFilter(next);
  };

  const open = (employee: EmployeeListItem) => router.push(`/employees/${employee.id}`);
  const nameOf = (employee: EmployeeListItem) => localized(employee, 'name', locale);
  const branchCodes = (employee: EmployeeListItem) =>
    employee.branches.length === 0
      ? NOTHING
      : employee.branches.map((branch) => branch.code).join(LIST_SEPARATOR);
  const roleNames = (employee: EmployeeListItem) =>
    employee.roles.length === 0
      ? NOTHING
      : employee.roles.map((role) => localized(role, 'name', locale)).join(LIST_SEPARATOR);
  const nameCell = (employee: EmployeeListItem) => (
    <span className="font-semibold" data-testid={`employee-row-${employee.employee_code}`}>
      <DataText>{nameOf(employee)}</DataText>
    </span>
  );
  const badges = (employee: EmployeeListItem) => (
    <span className="flex flex-wrap items-center gap-2">
      <StatusBadge table="users" code={employee.login_status} />
      <StatusBadge table="employees" code={employee.status} />
    </span>
  );

  const columns: readonly DataTableColumn<EmployeeListItem>[] = [
    { key: 'name', header: t('list.column.name'), kind: 'custom', render: nameCell },
    {
      key: 'code',
      header: t('list.column.code'),
      kind: 'text',
      value: (employee) => employee.employee_code,
    },
    { key: 'branches', header: t('list.column.branches'), kind: 'text', value: branchCodes },
    { key: 'roles', header: t('list.column.roles'), kind: 'text', value: roleNames },
    {
      key: 'login',
      header: t('list.column.login'),
      kind: 'status',
      value: (employee) => ({ table: 'users', code: employee.login_status }),
    },
    {
      key: 'status',
      header: t('list.column.status'),
      kind: 'status',
      value: (employee) => ({ table: 'employees', code: employee.status }),
    },
  ];

  let content;
  if (list.items.length === 0 && list.error !== null) {
    const { code, request_id } = screenProblem(list.error);
    content = (
      <MainQueryState error={list.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={list.retry}
        />
      </MainQueryState>
    );
  } else if (!list.loading && list.items.length === 0) {
    content = <EmptyState title={t('list.emptyFiltered')} />;
  } else {
    content = (
      <>
        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(employee) => employee.id}
          card={(employee) => ({
            fields: cardFields(nameCell(employee), [
              <span key="code" className="text-sm text-muted-foreground">
                {[employee.employee_code, branchCodes(employee)].join(' · ')}
              </span>,
              <span key="roles" className="text-sm">
                {roleNames(employee)}
              </span>,
              <span key="badges">{badges(employee)}</span>,
            ]),
          })}
          userId={me?.user.id ?? ''}
          storageKey="employees"
          loading={list.loading}
          onRowPress={open}
        />
        <Pagination list={list} />
      </>
    );
  }

  const branches = me?.branches_in_scope ?? [];
  return (
    <div className="grid w-full gap-6" data-testid="employee-list">
      <title>{tNav('employees')}</title>
      <PageHeader
        title={tNav('employees')}
        primary={{
          label: t('list.new'),
          allowed: access.create,
          onPress: () => router.push('/employees/new'),
          testId: 'employee-new',
        }}
        filterBar={
          <div className="flex flex-col gap-3">
            <div data-testid="employee-search">
              <FilterBar
                value={filter}
                onChange={change}
                presets={[]}
                search={{ placeholder: t('list.searchPlaceholder') }}
                statuses={{ table: 'employees', codes: STATUS_CODES }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label={t('list.column.branches')}
                className="flex flex-wrap gap-2"
                data-testid="employee-filter-branch"
              >
                <Button
                  variant={branchId === '' ? 'primary' : 'secondary'}
                  aria-pressed={branchId === ''}
                  onClick={() => setBranchId('')}
                >
                  {tBranch('all')}
                </Button>
                {branches.map((branch) => (
                  <Button
                    key={branch.id}
                    variant={branchId === branch.id ? 'primary' : 'secondary'}
                    aria-pressed={branchId === branch.id}
                    onClick={() => setBranchId(branch.id)}
                  >
                    {localized(branch, 'name', locale)}
                  </Button>
                ))}
              </div>
              <div
                role="group"
                className="flex flex-wrap gap-2"
                data-testid="employee-filter-login"
              >
                {LOGIN_STATUS_CODES.map((code) => (
                  <Button
                    key={code}
                    variant={loginStatus === code ? 'primary' : 'secondary'}
                    aria-pressed={loginStatus === code}
                    onClick={() => setLoginStatus(loginStatus === code ? undefined : code)}
                  >
                    {tLogin(LOGIN_STATUS_NAMES[code])}
                  </Button>
                ))}
              </div>
              <RoleFilter value={roleId} onChange={setRoleId} />
            </div>
          </div>
        }
      />
      {content}
    </div>
  );
}

/** The page: without an employee code the forbidden page, and no request is made. */
export function EmployeesScreen() {
  const access = useEmployeeAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <EmployeeList />;
}
