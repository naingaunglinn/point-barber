'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { isLocale } from '@point/i18n';
import { type AuditEventListItem, dateRangeForPreset, localized, todayMmt } from '@point/shared';
import {
  type CardFields,
  Button,
  DataTable,
  type DataTableColumn,
  DataText,
  DateText,
  EmptyState,
  ErrorState,
  PageHeader,
  Sheet,
  useMinWidth,
  useNow,
  TABLET,
} from '@point/ui';

import { AuditActionCode } from '../../../../../components/audit/AuditActionCode';
import { AuditDetailDrawer } from '../../../../../components/audit/AuditDetailDrawer';
import { type AuditFilterState, AuditFilters } from '../../../../../components/audit/AuditFilters';
import { useEntityLabel } from '../../../../../components/audit/labels';
import { useAuditAccess } from '../../../../../lib/audit/access';
import { type AuditFilter, useAuditEvents } from '../../../../../lib/audit/queries';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';

// /settings/audit-log — Settings › Audit log (add-audit-log-screen spec "Settings › Audit log lists the rows
// with the filters of AD-AUD-01" · AD-AUD-01 · AD-NAV-02 · AD-PERM-02 · AD-LIST-05 · AD-LAY-03 · design D8): the
// rows newest first with time, actor, action (its code), entity, branch and device — a table from 768 px, cards
// below, 25 at a time with *Load more*; filters by record type, person, branch, dates (opening on the last 7
// days) and source, kept in the address, behind a *Filters* button on a phone; a row opens its detail in a
// drawer (`?drawer=audit:<id>`). Nothing here edits or deletes. Without `audit.view`, the 403 page.

const NOTHING = '–';
const DATE_ADDRESS = /^\d{4}-\d{2}-\d{2}$/;
const DRAWER_PREFIX = 'audit:';
const OWN_PARAMS = ['entity', 'by', 'branch', 'source', 'from', 'to'] as const;

const dateOf = (value: string | null): string | undefined =>
  value !== null && DATE_ADDRESS.test(value) ? value : undefined;

function filtersFromAddress(search: URLSearchParams, today: string): AuditFilterState {
  const from = dateOf(search.get('from'));
  const to = dateOf(search.get('to'));
  const sources = search
    .getAll('source')
    .map(Number)
    .filter((source) => Number.isInteger(source) && source >= 1 && source <= 3);
  const week = dateRangeForPreset('last7Days', today);
  return {
    entity: search.get('entity') ?? '',
    actor: search.get('by') ?? '',
    branches: search.getAll('branch'),
    sources,
    // The range opens on the last 7 days (spec); an address with dates keeps its own.
    range:
      from === undefined && to === undefined
        ? { ...week, preset: 'last7Days' }
        : {
            ...(from === undefined ? {} : { from }),
            ...(to === undefined ? {} : { to }),
            preset: 'custom',
          },
  };
}

function queryOf(state: AuditFilterState): AuditFilter {
  const { from, to } = state.range;
  return {
    ...(state.entity === '' ? {} : { entityType: state.entity }),
    ...(state.actor === '' ? {} : { actorUserId: state.actor }),
    branchIds: state.branches,
    sources: state.sources,
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
  };
}

function AuditLogList() {
  const t = useTranslations('audit');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const search = useSearchParams();
  const now = useNow();
  const tablet = useMinWidth(TABLET);
  const access = useAuditAccess();
  const me = useMe().data;
  const entityLabel = useEntityLabel();
  const [filters, setFilters] = useState<AuditFilterState>(() =>
    filtersFromAddress(search, todayMmt(now)),
  );
  const [sheet, setSheet] = useState(false);
  const opened = search.get('drawer');
  const [drawerId, setDrawerId] = useState<string | null>(
    opened !== null && opened.startsWith(DRAWER_PREFIX) ? opened.slice(DRAWER_PREFIX.length) : null,
  );
  // The people on the rows read so far: no list of users with an audit id exists for the person filter.
  const [actors, setActors] = useState<ReadonlyMap<string, string>>(new Map());

  // The filters in the address (AD-LIST-05); the drawer's own `?drawer=` stays.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    for (const name of OWN_PARAMS) params.delete(name);
    if (filters.entity !== '') params.set('entity', filters.entity);
    if (filters.actor !== '') params.set('by', filters.actor);
    for (const branch of filters.branches) params.append('branch', branch);
    for (const source of filters.sources) params.append('source', String(source));
    if (filters.range.from !== undefined) params.set('from', filters.range.from);
    if (filters.range.to !== undefined) params.set('to', filters.range.to);
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [filters]);

  const list = useAuditEvents(queryOf(filters));
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];

  useEffect(() => {
    setActors((known) => {
      const next = new Map(known);
      for (const row of rows)
        if (row.actor !== null) next.set(row.actor.user_id, row.actor.display_name);
      return next.size === known.size ? known : next;
    });
  }, [rows]);

  const branchName = (row: AuditEventListItem) => {
    if (row.branch_id === null) return NOTHING;
    const branch = me?.branches_in_scope.find((b) => b.id === row.branch_id);
    return branch === undefined ? t('otherBranch') : localized(branch, 'name', locale);
  };
  const actorOf = (row: AuditEventListItem) =>
    row.actor === null ? t('system') : row.actor.display_name;

  const timeCell = (row: AuditEventListItem) => (
    <span data-testid={`audit-row-${row.id}`}>
      <DateText value={row.occurred_at} mode="datetime" />
    </span>
  );
  const actorCell = (row: AuditEventListItem) =>
    row.actor === null ? t('system') : <DataText>{row.actor.display_name}</DataText>;

  const columns: readonly DataTableColumn<AuditEventListItem>[] = [
    { key: 'time', header: t('column.time'), kind: 'custom', render: timeCell },
    { key: 'actor', header: t('column.actor'), kind: 'custom', render: actorCell },
    {
      key: 'action',
      header: t('column.action'),
      kind: 'custom',
      render: (row) => <AuditActionCode action={row.action} />,
    },
    {
      key: 'entity',
      header: t('column.entity'),
      kind: 'text',
      value: (row) => entityLabel(row.entity_type),
    },
    { key: 'branch', header: t('column.branch'), kind: 'text', value: branchName },
    {
      key: 'device',
      header: t('column.device'),
      kind: 'text',
      value: (row) => row.device_label ?? NOTHING,
    },
  ];
  const card = (row: AuditEventListItem): { readonly fields: CardFields } => ({
    fields: [
      timeCell(row),
      <span key="what" className="flex flex-wrap items-center gap-2">
        {actorCell(row)}
        <AuditActionCode action={row.action} />
      </span>,
      <span key="where" className="text-sm text-muted-foreground">
        {entityLabel(row.entity_type)} · {branchName(row)}
      </span>,
    ],
  });

  let content;
  if (rows.length === 0 && list.error !== null) {
    const { code, request_id } = screenProblem(list.error);
    content =
      code === 'range_too_long' ? (
        <p role="alert" className="font-semibold">
          {t('rangeTooLong')}
        </p>
      ) : (
        <MainQueryState error={list.error}>
          <ErrorState
            problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
            onRetry={() => void list.refetch()}
          />
        </MainQueryState>
      );
  } else if (!list.isPending && rows.length === 0) {
    content = <EmptyState title={t('empty')} />;
  } else {
    content = (
      <>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          card={card}
          onRowPress={(row) => setDrawerId(row.id)}
          userId={me?.user.id ?? ''}
          storageKey="audit-log"
          loading={list.isPending}
        />
        {list.hasNextPage ? (
          <div>
            <Button
              onClick={() => void list.fetchNextPage()}
              disabled={list.isFetchingNextPage}
              data-testid="audit-load-more"
            >
              {t('loadMore')}
            </Button>
          </div>
        ) : null}
      </>
    );
  }

  const filterControls = (
    <AuditFilters value={filters} onChange={setFilters} access={access} actors={actors} />
  );

  return (
    <div className="grid w-full gap-6" data-testid="audit-log">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        filterBar={
          tablet ? (
            filterControls
          ) : (
            <Button onClick={() => setSheet(true)} data-testid="audit-filters-open">
              {t('filter.open')}
            </Button>
          )
        }
      />
      {content}
      {tablet ? null : (
        <Sheet
          open={sheet}
          onOpenChange={setSheet}
          title={t('filter.open')}
          footer={
            <Button variant="primary" onClick={() => setSheet(false)}>
              {t('filter.done')}
            </Button>
          }
        >
          {filterControls}
        </Sheet>
      )}
      {drawerId === null ? null : (
        <AuditDetailDrawer
          id={drawerId}
          known={rows.find((row) => row.id === drawerId)}
          onOpen={setDrawerId}
          onClose={() => setDrawerId(null)}
        />
      )}
    </div>
  );
}

/** The page: without `audit.view` the forbidden page, and no request is made. */
export function AuditLogScreen() {
  const access = useAuditAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <AuditLogList />;
}
