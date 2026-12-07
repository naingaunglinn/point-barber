'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import { type CommissionPlan, CommissionPlanStatus, localized } from '@point/shared';
import {
  Button,
  DataTable,
  type DataTableColumn,
  DataText,
  EmptyState,
  ErrorState,
  FilterBar,
  type FilterValue,
  PageHeader,
  StatusBadge,
  filterFromSearch,
  useGuardedRouter,
} from '@point/ui';

import { useCommissionAccess } from '../../../../../lib/commission/access';
import { tierSummary } from '../../../../../lib/commission/form-values';
import { usePlans } from '../../../../../lib/commission/queries';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';

// /finance/commission-plans — Money › Commission plans (add-commission-plans spec "Plan list is a bounded
// read…" · AD-PAY-04 · AD-LAY-03 · AD-LIST-02 / 06 · AD-STATE-01 … 04 · AD-PERM-02 · design D9): the plans
// in the API's order (name, then id); from 768 px a table — Name · Tiers · Status — below it one card per plan.
// Chips: Active and Inactive (the status, in the address; none = both) and *Show archived* (include_archived).
// Each plan shows its tier summary and an *In use* chip; *New plan* needs `commission.create`. Without a
// company-scope commission code the forbidden page (P5-RULE-01 — hidden, never disabled).

const STATUS_CODES = [CommissionPlanStatus.ACTIVE, CommissionPlanStatus.INACTIVE];

export function CommissionPlansScreen() {
  const t = useTranslations('commission.list');
  const tNav = useTranslations('money.nav');
  const tTier = useTranslations('commission.tier');
  const locale = useLocale() as Locale;
  const search = useSearchParams();
  const router = useGuardedRouter();
  const access = useCommissionAccess();
  const me = useMe().data;
  const [filter, setFilter] = useState<FilterValue>(() => {
    const { status } = filterFromSearch(new URLSearchParams(search.toString()));
    return { status: status ?? [CommissionPlanStatus.ACTIVE] };
  });
  const [archived, setArchived] = useState(false);
  const statuses = (filter.status ?? []) as CommissionPlanStatus[];
  const plans = usePlans(
    { statuses: statuses.length === 0 ? STATUS_CODES : statuses, archived },
    access.any,
  );

  if (!access.any) return <RefusedPage code="forbidden" />;

  const rows = plans.data ?? [];
  const name = (plan: CommissionPlan) => localized(plan, 'name', locale);
  const summary = (plan: CommissionPlan) =>
    tierSummary(plan.tiers, { locale, noLimit: tTier('noLimit') });
  const badge = (plan: CommissionPlan) =>
    plan.archived_at === null &&
    plan.status === CommissionPlanStatus.ACTIVE ? null : plan.archived_at !== null ? (
      <span className="text-sm text-muted-foreground">{t('archived')}</span>
    ) : (
      <StatusBadge table="commission_plans" code={plan.status} />
    );
  const nameCell = (plan: CommissionPlan) => (
    <span className="flex flex-wrap items-center gap-2">
      <Link
        href={`/finance/commission-plans/${plan.id}`}
        className="font-semibold underline-offset-2 hover:underline"
        data-testid={`plan-row-${plan.id}`}
      >
        <DataText>{name(plan)}</DataText>
      </Link>
      {plan.in_use ? (
        <span
          className="rounded-full border border-border px-2 text-sm"
          data-testid={`plan-in-use-${plan.id}`}
        >
          {t('inUse')}
        </span>
      ) : null}
    </span>
  );

  const columns: readonly DataTableColumn<CommissionPlan>[] = [
    { key: 'name', header: t('column.name'), kind: 'custom', render: nameCell },
    { key: 'tiers', header: t('column.tiers'), kind: 'text', value: summary },
    { key: 'status', header: t('column.status'), kind: 'custom', render: badge },
  ];

  let content;
  if (plans.data === undefined && plans.isError) {
    const { code, request_id } = screenProblem(plans.error);
    content = (
      <MainQueryState error={plans.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => plans.refetch()}
        />
      </MainQueryState>
    );
  } else if (plans.data !== undefined && rows.length === 0) {
    content = (
      <EmptyState title={statuses.length === 1 && !archived ? t('empty') : t('emptyFiltered')} />
    );
  } else {
    content = (
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(plan) => plan.id}
        card={(plan) => {
          const status = badge(plan);
          const name = <span key="name">{nameCell(plan)}</span>;
          const tiers = <DataText key="tiers">{summary(plan)}</DataText>;
          return {
            fields:
              status === null ? [name, tiers] : [name, tiers, <span key="status">{status}</span>],
          };
        }}
        userId={me?.user.id ?? ''}
        storageKey="finance-commission-plans"
        loading={plans.isPending}
      />
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="commission-plans-list">
      <title>{tNav('commission_plans')}</title>
      <PageHeader
        title={tNav('commission_plans')}
        primary={{
          label: t('new'),
          allowed: access.create,
          onPress: () => router.push('/finance/commission-plans/new'),
          testId: 'plan-new',
        }}
        filterBar={
          <div className="flex flex-wrap items-start gap-2">
            <FilterBar
              value={filter}
              onChange={setFilter}
              presets={[]}
              statuses={{ table: 'commission_plans', codes: STATUS_CODES }}
            />
            <Button
              aria-pressed={archived}
              onClick={() => setArchived(!archived)}
              data-testid="plans-archived"
            >
              {t('showArchived')}
            </Button>
          </div>
        }
      />
      {content}
    </div>
  );
}
