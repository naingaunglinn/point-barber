'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type Metric,
  type ReportCatalogItem,
  type ReportKey,
  type ReportResult,
  ScopeType,
  formatDate,
  formatMoney,
  formatPercent,
  formatTime,
  moneyFromWire,
  todayMmt,
} from '@point/shared';
import {
  ALL_BRANCHES,
  Button,
  Drawer,
  EmptyState,
  ErrorState,
  FilterBar,
  type FilterValue,
  FlagChip,
  KpiRow,
  KpiTile,
  MoneyText,
  PageHeader,
  Skeleton,
  Switch,
  useFormat,
  useNow,
} from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import {
  REPORT_CONFIGS,
  REPORT_FLAG_CHIPS,
  REPORT_FLAG_NOTES,
  type ReportConfig,
} from '../../lib/reports/config';
import { useReport, useReportCatalog } from '../../lib/reports/queries';
import {
  type ReportState,
  queryOf,
  rangeOfPreset,
  searchOf,
  stateFromSearch,
} from '../../lib/reports/state';
import { MainQueryState, RefusedPage } from '../../lib/session/main-query-state';
import { useGrantsMe } from '../../lib/session/grants';
import { useMe } from '../../lib/session/use-me';
import { ChipToggle } from '../stock/ChipToggle';
import { ReportFilters } from './ReportFilters';
import { ReportMonthPivot } from './ReportMonthPivot';
import { ReportTableView } from './ReportTableView';

// The report screen (add-reports-sales spec "The report screen follows one layout" and "The report screen explains
// refusals and offers compare" · AD-RPT-01 · AD-RPT-02 · AD-DSH-03 · AD-STATE-01 … 04 · RS2 / RS5 / RS7 – RS9 ★ ·
// reading 14 · design D14): in this order the date range (FilterBar presets, opening on the catalogue's
// `default_preset`, `to` never after today), the branch choice (the branches of the caller's grant of the
// report's code; "All branches" only for a company-scope grant), the report's filters in a drawer and the
// compare switch, the summary cards (KpiTile), the flag chips above 0, the breakdown tables with their totals,
// the detail table with paging and sort, and "Generated …". Range, branch, filters, detail and sort are kept in
// the address. A refusal of the period (`range_too_long`, `report_timeout`, `date_in_future`) is a message above the
// last result, which stays. The Export menu is #68's and shows only when a report export key exists (part F).

const NOTHING = '—';
const PERIOD_REFUSALS = ['range_too_long', 'report_timeout', 'date_in_future'] as const;

/** A metric's value, written by its unit. */
function ValueText({ metric }: Readonly<{ metric: Metric }>): ReactNode {
  if (metric.value === null) return NOTHING;
  if (metric.unit === 'money') return <MoneyText amount={moneyFromWire(metric.value)} />;
  if (metric.unit === 'percent') return formatPercent(metric.value);
  return String(metric.value);
}

function Heading({ children }: Readonly<{ children: ReactNode }>) {
  return <h2 className="text-lg font-semibold">{children}</h2>;
}

function ReportBody({
  reportKey,
  item,
  config,
}: Readonly<{ reportKey: ReportKey; item: ReportCatalogItem; config: ReportConfig }>) {
  const t = useTranslations('reports');
  const tError = useTranslations('error');
  const tCommon = useTranslations('common');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const search = useSearchParams();
  const now = useNow();
  const today = todayMmt(now);
  const grants = useGrantsMe();
  const me = useMe().data;
  const switchLabel = useId();

  const mine = grants.grants.filter((grant) => grant.code === item.code);
  const company = mine.some((grant) => grant.scope_type === ScopeType.COMPANY);
  const branches = grants.branches_in_scope.filter(
    (branch) =>
      company ||
      mine.some(
        (grant) => grant.scope_type === ScopeType.COMPANY || grant.branch_ids.includes(branch.id),
      ),
  );
  const branchIds = branches.map((branch) => branch.id);

  const [state, setState] = useState<ReportState>(() =>
    stateFromSearch(new URLSearchParams(search.toString()), item, today, branchIds, company),
  );
  const [cursors, setCursors] = useState<readonly string[]>([]);
  const [drawer, setDrawer] = useState(false);
  const cursor = cursors.at(-1) ?? null;

  /** Any change of the query starts again on the first page. */
  const change = (patch: Partial<ReportState>) => {
    setState((current) => ({ ...current, ...patch }));
    setCursors([]);
  };

  // The state in the address (the page's other parameters kept), so a reload shows the same table.
  useEffect(() => {
    const next = searchOf(state, new URLSearchParams(window.location.search)).toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [state]);

  const result = useReport(reportKey, queryOf(state, cursor));
  // The last answer stays while a new request is refused (AD-RPT-01).
  const last = useRef<ReportResult | undefined>(undefined);
  if (result.data !== undefined) last.current = result.data;
  const shown = result.data ?? last.current;

  const range: FilterValue = {
    from: state.from,
    to: state.to,
    ...(state.preset === undefined ? {} : { preset: state.preset }),
  };
  const onRange = (next: FilterValue) => {
    // A preset never reaches past today (reading 14); a custom end is the user's and the API answers for it.
    const preset = next.preset;
    const clamped =
      preset !== undefined &&
      preset !== 'custom' &&
      next.from !== undefined &&
      next.to !== undefined
        ? { ...next, to: next.to > today ? today : next.to }
        : next;
    if (clamped.from === undefined || clamped.to === undefined) {
      const reset = rangeOfPreset(item.default_preset === 'today' ? 'today' : 'thisMonth', today);
      return change({ from: reset.from, to: reset.to, preset: undefined });
    }
    change({ from: clamped.from, to: clamped.to, preset: clamped.preset });
  };

  const problem = result.error === null ? null : screenProblem(result.error);
  const periodRefusal =
    problem !== null && (PERIOD_REFUSALS as readonly string[]).includes(problem.code)
      ? problem
      : null;
  const otherError = result.error !== null && periodRefusal === null;

  let body: ReactNode;
  if (shown === undefined && otherError && problem !== null) {
    body = (
      <MainQueryState error={result.error}>
        <ErrorState
          problem={{
            code: problem.code,
            ...(problem.request_id === '' ? {} : { request_id: problem.request_id }),
          }}
          onRetry={() => void result.refetch()}
        />
      </MainQueryState>
    );
  } else if (shown === undefined) {
    body = <Skeleton shape="card" />;
  } else {
    body = (
      <ReportAnswer
        reportKey={reportKey}
        config={config}
        answer={shown}
        item={item}
        state={state}
        change={change}
        cursors={cursors}
        setCursors={setCursors}
        userId={me?.user.id ?? ''}
        loading={result.isFetching}
      />
    );
  }

  const generated =
    shown === undefined
      ? null
      : t('generated', {
          date: formatDate(shown.generated_at, { locale }),
          time: formatTime(shown.generated_at, { locale }),
        });

  const branchChoices = company
    ? [ALL_BRANCHES, ...branchIds]
    : branchIds.length > 1
      ? branchIds
      : [];
  const branchName = (id: string) => {
    const found = branches.find((branch) => branch.id === id);
    return found === undefined
      ? id
      : locale === 'en' && found.name_en !== null
        ? found.name_en
        : found.name_mm;
  };
  const hasFilters = config.filters.length > 0;

  return (
    <div className="grid w-full gap-6" data-testid={`report-${reportKey}`}>
      <title>{t(`name.${reportKey}`)}</title>
      <PageHeader
        title={t(`name.${reportKey}`)}
        subtitle={t(`desc.${reportKey}`)}
        filterBar={
          <div className="flex flex-col gap-3">
            <FilterBar value={range} onChange={onRange} syncToUrl={false} />
            <div className="flex flex-wrap items-center gap-2">
              {branchChoices.length === 0 ? null : (
                <div
                  role="group"
                  aria-label={tCommon('branch.all')}
                  className="flex flex-wrap gap-2"
                  data-testid="report-branches"
                >
                  {branchChoices.map((choice) => (
                    <ChipToggle
                      key={choice}
                      pressed={state.branch === choice}
                      onPress={() => change({ branch: choice })}
                    >
                      {choice === ALL_BRANCHES ? tCommon('branch.all') : branchName(choice)}
                    </ChipToggle>
                  ))}
                </div>
              )}
              {hasFilters ? (
                <Button
                  variant="secondary"
                  onClick={() => setDrawer(true)}
                  data-testid="report-filters"
                >
                  {t('filters')}
                </Button>
              ) : null}
              {config.compare ? (
                <div className="flex items-center gap-2">
                  <Switch
                    checked={state.compare}
                    onChange={(compare) => change({ compare })}
                    aria-labelledby={switchLabel}
                    data-testid="report-compare"
                  />
                  <span id={switchLabel} className="text-sm">
                    {t('compare.toggle')}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        }
      />
      {periodRefusal === null ? null : (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
          data-testid="report-refusal"
        >
          {tError(periodRefusal.code, { max_days: Number(periodRefusal.context?.max_days ?? 0) })}
        </p>
      )}
      {body}
      {generated === null ? null : (
        <p className="text-sm text-muted-foreground" data-testid="report-generated">
          {generated}
        </p>
      )}
      {hasFilters ? (
        <Drawer open={drawer} onOpenChange={setDrawer} title={t('filters')}>
          <ReportFilters
            defs={config.filters}
            values={state.filters}
            onChange={(filters) => change({ filters })}
          />
        </Drawer>
      ) : null}
    </div>
  );
}

function ReportAnswer(
  props: Readonly<{
    reportKey: ReportKey;
    config: ReportConfig;
    answer: ReportResult;
    item: ReportCatalogItem;
    state: ReportState;
    change: (patch: Partial<ReportState>) => void;
    cursors: readonly string[];
    setCursors: (cursors: readonly string[]) => void;
    userId: string;
    loading: boolean;
  }>,
) {
  const { reportKey, config, answer, item, state, change, cursors, setCursors, userId, loading } =
    props;
  const t = useTranslations('reports');
  const tReport = useTranslations('report');
  const tCommon = useTranslations('common');
  const format = useFormat('ReportAnswer');
  const label = (key: string): string =>
    (tReport as unknown as { has: (key: string) => boolean }).has(`${reportKey}.${key}`)
      ? (tReport as unknown as (key: string) => string)(`${reportKey}.${key}`)
      : key;

  const previous = (metric: Metric): string => {
    const value = metric.comparison?.previous_value;
    if (value === null || value === undefined) return NOTHING;
    return metric.unit === 'money'
      ? formatMoney(moneyFromWire(value), {
          locale: format.locale,
          profile: format.profile,
          unit: true,
        })
      : metric.unit === 'percent'
        ? formatPercent(value)
        : String(value);
  };

  const flags = answer.flags.filter(
    (flag) => flag.count > 0 && REPORT_FLAG_CHIPS[flag.code] !== undefined,
  );
  const notes = answer.flags.filter(
    (flag) => flag.count > 0 && REPORT_FLAG_NOTES[flag.code] !== undefined,
  );
  const everyTableEmpty =
    answer.breakdowns.every((table) => table.rows.length === 0) &&
    (answer.detail === null || answer.detail.rows.length === 0);
  const sorts = state.detail === undefined ? undefined : config.detailSorts[state.detail];
  const detail = answer.detail;
  // ⑦'s monthly table is one row per employee and one column per month, all pages at once, so it has no pager.
  const pivoted = detail !== null && config.monthPivot === detail.key;

  return (
    <>
      <section className="grid gap-3" aria-label={t('summary')}>
        <KpiRow>
          {answer.summary.map((metric) => {
            const change_ = metric.comparison?.change_percent;
            return (
              <KpiTile
                key={metric.key}
                label={label(metric.key)}
                value={<ValueText metric={metric} />}
                updatedAt={answer.generated_at}
                {...(change_ === null || change_ === undefined
                  ? {}
                  : {
                      comparison: {
                        direction: change_ >= 0 ? ('up' as const) : ('down' as const),
                        percent: formatPercent(Math.abs(change_)),
                        label: t('compare.vs', { value: previous(metric) }),
                      },
                    })}
              />
            );
          })}
        </KpiRow>
        {flags.length === 0 ? null : (
          <ul className="flex flex-wrap gap-2" data-testid="report-flags">
            {flags.map((flag) => {
              const chip = REPORT_FLAG_CHIPS[flag.code];
              return chip === undefined ? null : (
                <li key={flag.code} className="flex items-center gap-1">
                  <FlagChip flag={chip} />
                  <span className="font-numeric text-sm font-semibold">{flag.count}</span>
                </li>
              );
            })}
          </ul>
        )}
        {notes.map((flag) => (
          <p
            key={flag.code}
            className="text-sm text-muted-foreground"
            data-testid={`report-note-${flag.code}`}
          >
            {t(REPORT_FLAG_NOTES[flag.code] ?? '')}
          </p>
        ))}
      </section>

      {everyTableEmpty ? <EmptyState title={t('empty')} /> : null}

      {answer.breakdowns.map((table) =>
        table.rows.length === 0 ? null : (
          <section key={table.key} className="grid gap-2" data-testid={`report-table-${table.key}`}>
            <Heading>{label(`table.${table.key}`)}</Heading>
            <ReportTableView
              reportKey={reportKey}
              table={table}
              config={config}
              userId={userId}
              loading={loading}
            />
          </section>
        ),
      )}

      {item.details.length === 0 ? null : (
        <section className="grid gap-2" data-testid="report-details">
          <Heading>{t('detail')}</Heading>
          <div role="group" aria-label={t('detail')} className="flex flex-wrap gap-2">
            {item.details.map((name) => (
              <ChipToggle
                key={name}
                pressed={state.detail === name}
                onPress={() =>
                  change({ detail: state.detail === name ? undefined : name, sort: undefined })
                }
              >
                {label(`table.${name}`)}
              </ChipToggle>
            ))}
          </div>
          {detail === null ? null : detail.rows.length === 0 ? (
            <EmptyState title={t('empty')} />
          ) : (
            <>
              {pivoted ? (
                <ReportMonthPivot
                  reportKey={reportKey}
                  config={config}
                  answer={answer}
                  table={detail}
                  query={queryOf(state, null)}
                />
              ) : (
                <ReportTableView
                  reportKey={reportKey}
                  table={detail}
                  config={config}
                  userId={userId}
                  loading={loading}
                  sort={{
                    current: state.sort,
                    fields: sorts ?? {},
                    onChange: (sort) => change({ sort }),
                  }}
                />
              )}
              {pivoted ? null : (
                <div className="flex items-center justify-end gap-2" data-testid="report-pager">
                  <Button
                    variant="secondary"
                    disabled={cursors.length === 0}
                    onClick={() => setCursors(cursors.slice(0, -1))}
                  >
                    {tCommon('action.previous')}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={detail.next_cursor === null}
                    onClick={() => {
                      if (detail.next_cursor !== null) setCursors([...cursors, detail.next_cursor]);
                    }}
                  >
                    {tCommon('action.next')}
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}

/** The page: the catalogue decides whether the caller holds the report; the screen of an unbuilt report is not found. */
export function ReportScreen({ reportKey }: Readonly<{ reportKey: ReportKey }>) {
  const catalogue = useReportCatalog();
  const config = REPORT_CONFIGS[reportKey];
  if (config === undefined) return <RefusedPage code="not_found" />;
  if (catalogue.isPending) return <Skeleton shape="card" />;
  if (catalogue.error !== null) {
    const problem = screenProblem(catalogue.error);
    return (
      <MainQueryState error={catalogue.error}>
        <ErrorState
          problem={{
            code: problem.code,
            ...(problem.request_id === '' ? {} : { request_id: problem.request_id }),
          }}
          onRetry={() => void catalogue.refetch()}
        />
      </MainQueryState>
    );
  }
  const item = catalogue.data.find((entry) => entry.key === reportKey);
  if (item === undefined) return <RefusedPage code="forbidden" />;
  return <ReportBody reportKey={reportKey} item={item} config={config} />;
}
