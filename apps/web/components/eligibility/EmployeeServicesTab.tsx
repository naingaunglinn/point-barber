'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import { type EligibilityRow, formatDate, localized } from '@point/shared';
import { EmptyState, ErrorState, Skeleton, Switch } from '@point/ui';

import { useBranches } from '../../lib/branches/queries';
import { groupByBranch } from '../../lib/eligibility/employee-services';
import { useEmployeeEligibilities, useServiceNames } from '../../lib/eligibility/queries';
import type { EmployeeTabProps } from '../../lib/employees/registry';
import { screenProblem } from '../../lib/pos/problem';

// The Services tab of the employee page (add-service-eligibility spec "The employee detail page has a Services
// tab" · AD-EMP-02 · P2.ELG.03 · AD-PERM-02 · AD-FORM-15): the employee's rows as of today grouped by branch —
// service name, Home ✔ or —, "from" date and "until" date when set — read-only; the History switch reloads with
// `include_history=true`. The API gives the branches the caller covers only; the tab is registered for holders
// of an eligibility code (lib/eligibility/employee-services-tab.tsx). Error state only when `data` is
// undefined (CG-UI error order); a failed reload keeps the rows.

function Row({ row, name }: Readonly<{ row: EligibilityRow; name: string }>) {
  const t = useTranslations('eligibility');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const date = (value: string) => formatDate(value, { locale });
  const key = `${row.service_id}-${row.effective_from}`;
  return (
    <li
      className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3"
      data-testid={`eligibility-row-${key}`}
    >
      <span className="font-semibold">{name}</span>
      <span className="flex flex-wrap items-baseline gap-x-4 text-sm">
        <span>
          {t('grid.home')}{' '}
          <span
            role="img"
            aria-label={row.home_allowed ? t('services.homeOn') : t('services.homeOff')}
            data-testid={`eligibility-home-${key}`}
          >
            {row.home_allowed ? '✔' : '—'}
          </span>
        </span>
        <span data-testid={`eligibility-from-${key}`}>
          {t('grid.fromDate', { date: date(row.effective_from) })}
        </span>
        {row.effective_to === null ? null : (
          <span data-testid={`eligibility-until-${key}`}>
            {t('grid.untilDate', { date: date(row.effective_to) })}
          </span>
        )}
      </span>
    </li>
  );
}

export function EmployeeServicesTab({ employee }: EmployeeTabProps) {
  const t = useTranslations('eligibility');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const [history, setHistory] = useState(false);
  const rows = useEmployeeEligibilities(employee.id, history);
  const branches = useBranches();
  const serviceIds = [...new Set((rows.data?.items ?? []).map((row) => row.service_id))];
  const services = useServiceNames(serviceIds);

  if (rows.data === undefined) {
    if (rows.isError) {
      const { code, request_id } = screenProblem(rows.error);
      return (
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => rows.refetch()}
        />
      );
    }
    return (
      <div aria-busy="true" data-testid="employee-services-loading">
        <Skeleton shape="row" count={3} />
      </div>
    );
  }
  if (services.error !== null && services.names.size < serviceIds.length) {
    const { code, request_id } = screenProblem(services.error);
    return (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => services.refetch()}
      />
    );
  }
  if (services.isPending || branches.data === undefined) {
    return (
      <div aria-busy="true" data-testid="employee-services-loading">
        <Skeleton shape="row" count={3} />
      </div>
    );
  }

  const groups = groupByBranch(rows.data.items);
  const nameOf = (serviceId: string) => {
    const service = services.names.get(serviceId);
    return service === undefined ? '' : localized(service, 'name', locale);
  };
  const branchName = (branchId: string) => {
    const branch = branches.data.find((candidate) => candidate.id === branchId);
    return branch === undefined ? '' : localized(branch, 'name', locale);
  };

  return (
    <div className="grid gap-4" data-testid="employee-services">
      <label className="flex items-center gap-2">
        <Switch
          checked={history}
          onChange={setHistory}
          aria-label={t('services.history')}
          data-testid="employee-services-history"
        />
        <span>{t('services.history')}</span>
      </label>
      {groups.length === 0 ? (
        <EmptyState title={t('services.empty')} />
      ) : (
        groups.map((group) => (
          <section
            key={group.branch_id}
            className="grid gap-1"
            data-testid={`employee-services-branch-${group.branch_id}`}
          >
            <h3 className="font-semibold">{branchName(group.branch_id)}</h3>
            <ul className="grid divide-y divide-border rounded-md border border-border px-3">
              {group.rows.map((row) => (
                <Row
                  key={`${row.service_id}-${row.effective_from}`}
                  row={row}
                  name={nameOf(row.service_id)}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
