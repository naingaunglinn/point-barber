'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState, type KeyboardEvent } from 'react';

import { isLocale } from '@point/i18n';
import { type EmployeeDto, localized, todayMmt } from '@point/shared';
import { Button, DataText, ErrorState, PageHeader, Skeleton, StatusBadge, useNow } from '@point/ui';

import { useStatusActions } from '../../../../../components/employees/StatusActions';
import { useEmployeeAccess } from '../../../../../lib/employees/access';
import { activeBranchIds } from '../../../../../lib/employees/assignments';
import '../../../../../lib/employees/employee-tabs';
import { useEmployee } from '../../../../../lib/employees/queries';
import { useEmployeeTabs } from '../../../../../lib/employees/registry';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useCan } from '../../../../../lib/session/grants';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';

// /employees/[id] — the employee page (add-employee-management spec "The employee page has the tabs the caller
// may use and a header with the status" · AD-EMP-02 · AD-DET-01 / 02 · AD-LIST-03 · AD-CMP-05 · AD-PERM-02 ·
// AD-STATE-04 · task 10.1): a full page with the header — name, code, the employee-status badge and the login
// badge — and the tab strip built from the registry. The tab is kept in the address (`?tab=`); an unknown or
// hidden tab falls back to the first visible one. A caller with no `employee.*` code gets the 403 page
// before any request — also for his own id: his own record is `/profile`, so the page has no own-record case;
// an employee outside the scope of a caller who holds a code answers 404 and gets the 404 page. The actions
// for the status come with the status dialog (task 10.4).

function Tabs({ employee }: Readonly<{ employee: EmployeeDto }>) {
  const t = useTranslations();
  const search = useSearchParams();
  const can = useCan();
  const today = todayMmt(useNow());
  const tabs = useEmployeeTabs({
    can,
    employee: {
      id: employee.id,
      user_id: employee.user.id,
      branch_ids: activeBranchIds(employee.branches, today),
    },
  });
  const [chosen, setChosen] = useState(search.get('tab'));
  const active = tabs.find((tab) => tab.key === chosen) ?? tabs[0];
  if (active === undefined) return null;
  const Content = active.content;
  const choose = (key: string) => {
    setChosen(key);
    const params = new URLSearchParams(window.location.search);
    params.set('tab', key);
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}?${params.toString()}${window.location.hash}`,
    );
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const index = tabs.indexOf(active);
    const next = tabs[(index + step + tabs.length) % tabs.length];
    if (next !== undefined) choose(next.key);
  };
  return (
    <div className="grid gap-6">
      <div role="tablist" className="flex gap-2 overflow-x-auto border-b border-border">
        {tabs.map((tab) => (
          <Button
            key={tab.key}
            variant="ghost"
            role="tab"
            id={`employee-tab-${tab.key}`}
            aria-selected={active.key === tab.key}
            aria-controls="employee-tabpanel"
            tabIndex={active.key === tab.key ? 0 : -1}
            data-testid={`employee-tab-${tab.key}`}
            className="-mb-px rounded-b-none border-b-2 border-transparent text-muted-foreground aria-selected:border-primary aria-selected:text-foreground"
            onKeyDown={onKeyDown}
            onClick={() => choose(tab.key)}
          >
            {/* The key is the tab owner's; `pnpm i18n:check` proves each one exists in both languages. */}
            {(t as unknown as (key: string) => string)(tab.labelKey)}
          </Button>
        ))}
      </div>
      <div role="tabpanel" id="employee-tabpanel" aria-labelledby={`employee-tab-${active.key}`}>
        <Content employee={employee} />
      </div>
    </div>
  );
}

function Detail({ employee }: Readonly<{ employee: EmployeeDto }>) {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const name = localized(employee, 'name', locale);
  const { actions, dialog, alert } = useStatusActions(employee);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="employee-header">
      <title>{`${name} · ${employee.employee_code}`}</title>
      <PageHeader
        title={name}
        secondary={actions}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <DataText>{employee.employee_code}</DataText>
            <span data-testid="employee-status-badge">
              <StatusBadge table="employees" code={employee.status} />
            </span>
            <span data-testid="employee-login-badge">
              <StatusBadge table="users" code={employee.user.status} />
            </span>
          </span>
        }
      />
      {alert}
      <Tabs employee={employee} />
      {dialog}
    </div>
  );
}

function EmployeePage({ id }: Readonly<{ id: string }>) {
  const employee = useEmployee(id);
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
      <div aria-busy="true" data-testid="employee-loading">
        <Skeleton shape="row" count={6} />
      </div>
    );
  }
  return <Detail employee={employee.data} />;
}

/** The page: without an employee code the forbidden page, and no request is made. */
export function EmployeeScreen({ id }: Readonly<{ id: string }>) {
  const access = useEmployeeAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <EmployeePage id={id} />;
}
