'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type ServiceListItemDto,
  ServicePricingMode,
  ServiceStatus,
  localized,
} from '@point/shared';
import {
  ChoiceGroup,
  DataTable,
  type DataTableColumn,
  DataText,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  usePagedList,
} from '@point/ui';

import { usePriceAccess } from '../../../../../lib/prices/access';
import { screenProblem } from '../../../../../lib/pos/problem';
import { fetchServicesPage } from '../../../../../lib/services/queries';
import { useBranch } from '../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';
import { useRouter } from 'next/navigation';

// /settings/prices — Settings › Prices (add-service-prices task 8.1 · spec "The price page opens from the
// service form and from Settings › Prices" · owner SP7 · AD-NAV-02 · AD-PERM-02 / 04 · AD-LIST-01): for a branch
// chosen among the branches the caller's `price.view⁺` covers, the services sold there (P2.SVC.01) in
// catalogue order, from 768 px a table and below it one card per service; a row opens that service's price
// page. Without a price code the 403 page. The branch lives in the address (`?branch=`), so Back restores it.

const ACTIVE = [ServiceStatus.ACTIVE];

export function PricesScreen() {
  const access = usePriceAccess();
  return access.any ? <PricesList /> : <RefusedPage code="forbidden" />;
}

function PricesList() {
  const t = useTranslations('prices');
  const services = useTranslations('services');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const search = useSearchParams();
  const access = usePriceAccess();
  const context = useBranch();
  const me = useMe().data;
  const asked = search.get('branch');
  const branch =
    access.branches.find((option) => option.id === asked) ??
    access.branches.find((option) => option.id === context.branchId) ??
    access.branches[0];
  const [attempt, setAttempt] = useState(0);
  const filters = { status: ACTIVE, branchId: branch?.id };
  const list = usePagedList<ServiceListItemDto>({
    fetchPage: (request) =>
      branch === undefined
        ? Promise.resolve({ items: [], next_cursor: null, total: null })
        : fetchServicesPage(filters, request),
    resetKey: JSON.stringify([filters, attempt]),
  });

  const open = (service: ServiceListItemDto) =>
    `/settings/prices/${service.id}?branch=${branch?.id ?? ''}`;
  const mode = (service: ServiceListItemDto) =>
    service.pricing_mode === ServicePricingMode.OPTIONS
      ? services('list.mode.options')
      : services('list.mode.simple');
  const name = (service: ServiceListItemDto) => (
    <Link
      href={open(service)}
      className="font-semibold underline-offset-2 hover:underline"
      data-testid={`price-row-${service.id}`}
    >
      <DataText>{localized(service, 'name', locale)}</DataText>
    </Link>
  );
  const columns: readonly DataTableColumn<ServiceListItemDto>[] = [
    { key: 'name', header: services('list.column.name'), kind: 'custom', render: name },
    { key: 'mode', header: services('list.column.mode'), kind: 'text', value: mode },
  ];

  let content;
  if (list.items.length === 0 && list.error !== null) {
    const { code, request_id } = screenProblem(list.error);
    content = (
      <MainQueryState error={list.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => setAttempt(attempt + 1)}
        />
      </MainQueryState>
    );
  } else if (!list.loading && list.items.length === 0) {
    content = <EmptyState title={t('list.empty')} />;
  } else {
    content = (
      <DataTable
        columns={columns}
        rows={list.items}
        rowKey={(service) => service.id}
        card={(service) => ({
          fields: [name(service), <DataText key="mode">{mode(service)}</DataText>],
        })}
        userId={me?.user.id ?? ''}
        storageKey="settings-prices"
        loading={list.loading}
      />
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="prices-list">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      {branch === undefined ? null : (
        <ChoiceGroup
          label={t('branch')}
          options={access.branches.map((option) => ({
            value: option.id,
            label: localized(option, 'name', locale),
            testId: `prices-branch-${option.code}`,
          }))}
          value={branch.id}
          onChange={(id) => router.push(`/settings/prices?branch=${id}`)}
        />
      )}
      {content}
      <Pagination list={list} />
    </div>
  );
}
