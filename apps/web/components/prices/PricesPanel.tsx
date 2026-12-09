'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  type PriceCellDto,
  ServicePricingMode,
  errorMessageKey,
  type WarningDto,
  formatDate,
  formatMoney,
  localized,
  moneyFromWire,
  todayMmt,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  ConfirmDialog,
  DataText,
  EmptyState,
  ErrorState,
  type GridBranch,
  type GridLocation,
  Skeleton,
  FormAlert,
  toast,
  useFormat,
  useNow,
} from '@point/ui';

import { isBookingWarning } from '../../lib/booking/warnings';
import { screenProblem } from '../../lib/pos/problem';
import { usePriceAccess } from '../../lib/prices/access';
import { editorGroups, startingCells, variantMap } from '../../lib/prices/grid-model';
import {
  type PriceLocation,
  usePickableEmployees,
  usePriceGrid,
  useServiceDetail,
  useWithdrawPrices,
} from '../../lib/prices/queries';
import { useBranch } from '../../lib/session/branch';
import { MainQueryState } from '../../lib/session/main-query-state';
import { useMe } from '../../lib/session/use-me';
import { BookingWarnings } from '../booking/BookingWarnings';
import { PriceGridEdit, type PriceEditResult } from './PriceGridEdit';
import { PriceGridSchedule } from './PriceGridSchedule';
import { type HistoryKey, PriceHistoryDrawer } from './PriceHistoryDrawer';

// The price page's body (add-service-prices tasks 8.2 – 8.6 · design D9 · spec "The price page opens from the
// service form and from Settings › Prices" and "The price page shows the current grid beside every scheduled
// grid"): one service. The branch (of those that sell it and that the caller's price code covers) and Shop /
// Home are chosen here; below them the current grid beside every scheduled grid, read-only, then "Change
// prices" for a `price.update` holder, which swaps in the editor. The full page `/settings/prices/<id>` and the
// Prices tab of the service form both show this panel. A holder of `price.view` alone sees no control.

export interface PricesPanelProps {
  readonly serviceId: string;
  /** The branch to open on (the address of the page); else the branch chip, else the first branch. */
  readonly initialBranchId?: string | undefined;
}

export function PricesPanel({ serviceId, initialBranchId }: PricesPanelProps) {
  const t = useTranslations('prices');
  const all = useTranslations();
  const grid = useTranslations('common.grid');
  const { locale, profile } = useFormat('PricesPanel');
  const access = usePriceAccess();
  const me = useMe().data;
  const today = todayMmt(useNow());
  const service = useServiceDetail(serviceId);

  const sells = new Set(
    (service.data?.branches ?? []).filter((row) => row.sold).map((row) => row.branch_id),
  );
  const branches: readonly GridBranch[] = access.branches
    .filter((branch) => sells.has(branch.id))
    .map((branch) => ({
      id: branch.id,
      code: branch.code,
      name_mm: branch.name_mm,
      name_en: branch.name_en,
    }));
  const [chosen, setChosen] = useState<string | null>(null);
  const [place, setPlace] = useState<PriceLocation>('shop');
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState<HistoryKey | null>(null);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<readonly WarningDto[]>([]);
  const [refusal, setRefusal] = useState<{ code: string; request_id: string } | null>(null);
  // The copy's own skip warnings are cells; the booking warnings have their own alert under them.
  const copyWarnings = warnings.filter((warning) => !isBookingWarning(warning));
  const context = useBranch();
  const branch =
    branches.find((option) => option.id === chosen) ??
    branches.find((option) => option.id === initialBranchId) ??
    branches.find((option) => option.id === context.branchId) ??
    branches[0];
  const location: GridLocation = place;

  const current = usePriceGrid(serviceId, branch?.id, place, null, branch !== undefined);
  const people = usePickableEmployees(branch?.id, today, branch !== undefined);
  const withdraw = useWithdrawPrices(serviceId);

  if (service.data === undefined && service.isError) {
    const { code, request_id } = screenProblem(service.error);
    return (
      <MainQueryState error={service.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => service.refetch()}
        />
      </MainQueryState>
    );
  }
  if (service.data === undefined) return <Skeleton shape="row" count={4} />;
  const detail = service.data;
  if (branch === undefined) return <EmptyState title={t('empty.noBranch')} />;

  const mode = detail.pricing_mode === ServicePricingMode.OPTIONS ? 'options' : 'simple';
  const groups = editorGroups(detail.options);
  const map = variantMap(detail.options);
  const names = new Map((people.data ?? []).map((person) => [person.id, person.display_name]));
  const serviceName = localized(detail, 'name', locale);
  const minutes =
    detail.branches.find((row) => row.branch_id === branch.id)?.duration_minutes ?? 30;
  const label = (cell: PriceCellDto): string => {
    if (cell.employee_id !== undefined && cell.employee_id !== null) {
      return names.get(cell.employee_id) ?? '—';
    }
    const variant = cell.service_variant_id ?? null;
    if (variant === null) return serviceName;
    const values = detail.options.groups.flatMap((group) => group.values);
    const parts = (map.valuesOf.get(variant) ?? []).map((id) => {
      const value = values.find((item) => item.id === id);
      return value === undefined ? '' : localized(value, 'name', locale);
    });
    return `${serviceName} · ${parts.join(' · ')}`;
  };
  const branchName = (row: GridBranch) =>
    locale === 'my' ? row.name_mm : (row.name_en ?? row.name_mm);
  const canUpdate = access.canUpdate(branch.id);

  const start = (date: string) => ({
    date: formatDate(date, { locale }),
  });
  // The grid a scheduled grid follows, to name the prices that start on it.
  const startingOn = (date: string): PriceCellDto[] => {
    const grids = [
      current.data?.cells ?? [],
      ...(current.data?.scheduled ?? []).map((entry) => entry.cells),
    ];
    const index = (current.data?.scheduled ?? []).findIndex(
      (entry) => entry.effective_from === date,
    );
    return index < 0 ? [] : startingCells(grids[index] ?? [], grids[index + 1] ?? []);
  };
  const confirmWithdraw = async () => {
    if (withdrawing === null) return;
    try {
      await withdraw.mutateAsync({
        branch_id: branch.id,
        location_type: place === 'shop' ? 1 : 2,
        effective_from: withdrawing,
      });
      setRefusal(null);
      toast.success(t('toast.withdrawn'));
    } catch (error) {
      // Not tied to a cell: the inline alert at the top of the page (AD-FORM-04).
      const { code, request_id } = screenProblem(error);
      setRefusal({ code, request_id });
    } finally {
      setWithdrawing(null);
    }
  };

  let body;
  if (editing && canUpdate) {
    body = (
      <PriceGridEdit
        serviceId={serviceId}
        service={detail}
        branch={branch}
        branches={branches}
        location={location}
        mode={mode}
        groups={groups}
        map={map}
        defaultDurationMinutes={minutes}
        today={today}
        serviceName={serviceName}
        labelOf={label}
        userId={me?.user.id ?? ''}
        onClose={(result?: PriceEditResult) => {
          setEditing(false);
          setWarnings(result?.warnings ?? []);
        }}
      />
    );
  } else if (current.data === undefined && current.isError) {
    const { code, request_id } = screenProblem(current.error);
    body = (
      <MainQueryState error={current.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => current.refetch()}
        />
      </MainQueryState>
    );
  } else if (current.data === undefined) {
    body = <Skeleton shape="row" count={4} />;
  } else {
    body = (
      <PriceGridSchedule
        grid={current.data}
        branch={branch}
        location={location}
        groups={groups}
        mode={mode}
        map={map}
        defaultDurationMinutes={minutes}
        names={names}
        canWithdraw={access.canDelete(branch.id)}
        onWithdraw={setWithdrawing}
        onHistory={setHistory}
      />
    );
  }

  const ending = withdrawing === null ? [] : startingOn(withdrawing);
  const historyTitle =
    history === null
      ? ''
      : label({
          price_amount: null,
          ...(history.variantId === null ? {} : { service_variant_id: history.variantId }),
          ...(history.employeeId === null ? {} : { employee_id: history.employeeId }),
        });
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="prices-panel">
      {editing ? null : (
        <div className="flex flex-wrap items-end gap-4">
          {branches.length > 1 ? (
            <ChoiceGroup
              label={t('branch')}
              options={branches.map((option) => ({
                value: option.id,
                label: branchName(option),
                testId: `prices-branch-${option.code}`,
              }))}
              value={branch.id}
              onChange={setChosen}
            />
          ) : (
            <p className="font-semibold" data-testid="prices-branch">
              <DataText>{branchName(branch)}</DataText>
            </p>
          )}
          <ChoiceGroup
            aria-label={t('location')}
            options={[
              { value: 'shop', label: grid('shop'), testId: 'prices-location-shop' },
              { value: 'home', label: grid('home'), testId: 'prices-location-home' },
            ]}
            value={place}
            onChange={setPlace}
          />
          {canUpdate ? (
            <Button variant="primary" onClick={() => setEditing(true)} data-testid="prices-change">
              {t('change')}
            </Button>
          ) : null}
        </div>
      )}
      {refusal === null ? null : <FormAlert problem={refusal} data-testid="price-alert" />}
      {copyWarnings.length === 0 ? null : (
        <div className="rounded-md border border-border p-3 text-sm" data-testid="price-warnings">
          {copyWarnings.map((warning) => (
            <div key={warning.code}>
              <p className="font-semibold">{all(errorMessageKey(warning.code))}</p>
              <ul className="list-disc ps-5">
                {(warning.items ?? []).map((item, index) => (
                  <li key={index}>
                    <DataText>{label(item as PriceCellDto)}</DataText>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <BookingWarnings warnings={warnings} />
      {body}
      <PriceHistoryDrawer
        serviceId={serviceId}
        branchId={branch.id}
        location={place}
        cell={history}
        title={historyTitle}
        onClose={() => setHistory(null)}
      />
      <ConfirmDialog
        open={withdrawing !== null}
        title={t('withdraw.title', start(withdrawing ?? today))}
        consequence={t('withdraw.consequence', start(withdrawing ?? today))}
        confirmLabel={t('withdraw.confirm')}
        destructive
        onConfirm={confirmWithdraw}
        onCancel={() => setWithdrawing(null)}
      >
        <ul className="list-disc ps-5 text-sm" data-testid="withdraw-items">
          {ending.map((cell) => (
            <li key={`${cell.service_variant_id ?? ''}|${cell.employee_id ?? ''}`}>
              <DataText>
                {t('confirm.item', {
                  name: label(cell),
                  price: formatMoney(moneyFromWire(cell.price_amount ?? 0), { locale, profile }),
                })}
              </DataText>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </div>
  );
}
