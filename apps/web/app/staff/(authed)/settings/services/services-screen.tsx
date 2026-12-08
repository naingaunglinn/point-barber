'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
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
  ALL_BRANCHES,
  DataTable,
  type DataTableColumn,
  DataText,
  EmptyState,
  ErrorState,
  FilterBar,
  type FilterValue,
  FlagChip,
  PageHeader,
  Pagination,
  StatusBadge,
  filterFromSearch,
  usePagedList,
} from '@point/ui';

import { ServiceCategoryPanel } from '../../../../../components/services/ServiceCategoryPanel';
import { type ServiceAccess, useServiceAccess } from '../../../../../lib/services/access';
import { fetchServicesPage, useServiceCategories } from '../../../../../lib/services/queries';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useBranch } from '../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';

// /settings/services — Settings › Services & categories, the service list (add-service-catalogue spec "The
// service list and the category panel" · AD-SVC-01 · AD-LIST-01 / 02 / 05 · AD-STATE-01 … 04 · design
// D11): P2.SVC.01 as the management list, in catalogue order; from 768 px a table — Name · Category ·
// Pricing · Branches · Duration · Status — below it one card per service. A service sold at a branch with
// no price there carries the "No price" flag with the branch codes. Filters: the search text and the
// status chips Active / Inactive (in the address; none = both), and the branch of the branch chip. 25 rows
// a page by cursor. New service needs company-scope service.create. Without a service code the forbidden
// page. The category panel (task 7.3) stands beside the list; the service page and the form follow.

const STATUS_CODES = [ServiceStatus.ACTIVE, ServiceStatus.INACTIVE];

/** The name in the UI language (AD-L10N-03 fallback), carrying the row's test id; it opens the service page. */
function NameCell({ id, name }: Readonly<{ id: string; name: string }>) {
  return (
    <span className="font-semibold" data-testid={`service-row-${id}`}>
      <Link href={`/settings/services/${id}`} className="underline-offset-4 hover:underline">
        <DataText>{name}</DataText>
      </Link>
    </span>
  );
}

export function ServicesScreen() {
  const access = useServiceAccess();
  // The list is read only for a holder of a service code: the hooks of the list live below this check.
  return access.any ? <ServicesList access={access} /> : <RefusedPage code="forbidden" />;
}

function ServicesList({ access }: Readonly<{ access: ServiceAccess }>) {
  const t = useTranslations('services');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const search = useSearchParams();
  const me = useMe().data;
  const { branchId } = useBranch();
  const categories = useServiceCategories();
  const [filter, setFilter] = useState<FilterValue>(() =>
    filterFromSearch(new URLSearchParams(search.toString())),
  );
  const filters = {
    q: filter.q,
    status: filter.status,
    branchId: branchId === ALL_BRANCHES ? undefined : branchId,
  };
  // Retry asks for the first page again: a new key restarts the list.
  const [attempt, setAttempt] = useState(0);
  const list = usePagedList<ServiceListItemDto>({
    fetchPage: (request) => fetchServicesPage(filters, request),
    resetKey: JSON.stringify([filters, attempt]),
  });

  const categoryName = (id: string) => {
    const category = categories.data?.find((item) => item.id === id);
    return category === undefined ? '' : localized(category, 'name', locale);
  };
  const codesOf = (ids: readonly string[]) =>
    ids
      .map((id) => me?.branches_in_scope.find((branch) => branch.id === id)?.code ?? '')
      .join(', ');
  const mode = (service: ServiceListItemDto) =>
    service.pricing_mode === ServicePricingMode.OPTIONS
      ? t('list.mode.options')
      : t('list.mode.simple');
  const duration = (service: ServiceListItemDto) => {
    const { min, max } = service.duration_range;
    if (max === 0) return t('list.none');
    return min === max
      ? t('list.duration.single', { n: min })
      : t('list.duration.range', { min, max });
  };
  // AD-CMP-05 master data: an ACTIVE service has no badge; INACTIVE the muted one.
  const badge = (service: ServiceListItemDto) =>
    service.status === ServiceStatus.INACTIVE ? (
      <StatusBadge table="services" code={service.status} />
    ) : null;
  const flag = (service: ServiceListItemDto) =>
    (service.unpriced_branch_ids ?? []).length === 0 ? null : (
      <FlagChip flag="no_price" name={codesOf(service.unpriced_branch_ids ?? [])} />
    );
  const branches = (service: ServiceListItemDto) =>
    service.branch_ids.length === 0 ? t('list.none') : codesOf(service.branch_ids);
  const rowStatus = (service: ServiceListItemDto) => (
    <span className="flex flex-wrap items-center gap-2">
      {badge(service)}
      {flag(service)}
    </span>
  );

  const columns: readonly DataTableColumn<ServiceListItemDto>[] = [
    {
      key: 'name',
      header: t('list.column.name'),
      kind: 'custom',
      render: (service) => <NameCell id={service.id} name={localized(service, 'name', locale)} />,
    },
    {
      key: 'category',
      header: t('list.column.category'),
      kind: 'text',
      value: (service) => categoryName(service.category_id),
    },
    { key: 'mode', header: t('list.column.mode'), kind: 'text', value: mode },
    { key: 'branches', header: t('list.column.branches'), kind: 'text', value: branches },
    { key: 'duration', header: t('list.column.duration'), kind: 'text', value: duration },
    { key: 'status', header: t('list.column.status'), kind: 'custom', render: rowStatus },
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
    content = <EmptyState title={t('list.emptyFiltered')} />;
  } else {
    content = (
      <DataTable
        columns={columns}
        rows={list.items}
        rowKey={(service) => service.id}
        card={(service) => ({
          fields: [
            <NameCell key="name" id={service.id} name={localized(service, 'name', locale)} />,
            <DataText key="category">{categoryName(service.category_id)}</DataText>,
            // A card holds four lines (CardFields): the duration and the branches share one.
            <DataText key="where">{`${duration(service)} · ${branches(service)}`}</DataText>,
            <span key="status">{rowStatus(service)}</span>,
          ],
        })}
        userId={me?.user.id ?? ''}
        storageKey="settings-services"
        loading={list.loading}
      />
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="services-list">
      <title>{t('list.title')}</title>
      <PageHeader
        title={t('list.title')}
        primary={{
          label: t('list.new'),
          allowed: access.create,
          onPress: () => router.push('/settings/services/new'),
          testId: 'service-new',
        }}
        filterBar={
          <FilterBar
            value={filter}
            onChange={setFilter}
            search={{ placeholder: t('list.search') }}
            presets={[]}
            statuses={{ table: 'services', codes: STATUS_CODES }}
          />
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(16rem,20rem)_1fr]">
        <ServiceCategoryPanel access={access} />
        <div className="grid gap-4">
          {content}
          <Pagination list={list} />
        </div>
      </div>
    </div>
  );
}
