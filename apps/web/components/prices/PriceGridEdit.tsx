'use client';

import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  ErrorCode,
  type Problem,
  errorMessageKey,
  type PriceCellDto,
  type PriceGridDto,
  type ServiceDto,
  type WarningDto,
  formatDate,
  formatMoney,
  moneyFromWire,
  nextBusinessDate,
} from '@point/shared';
import {
  Button,
  ConfirmDialog,
  DataText,
  FormAlert,
  type GridBranch,
  type GridLocation,
  PriceGridEditor,
  type PriceGridGroups,
  Skeleton,
  toast,
  useFormat,
  useUnsavedChanges,
} from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import {
  type EditorGrid,
  type VariantMap,
  endingCells,
  stoppedCells,
  toEditorGrid,
  toWire,
  wireKey,
} from '../../lib/prices/grid-model';
import { priceKeys } from '../../lib/prices/prices.keys';
import {
  LOCATION,
  fetchPriceGrid,
  useCopyPrices,
  usePickableEmployees,
  usePriceGrid,
  useSetPrices,
} from '../../lib/prices/queries';
import { usePriceAccess } from '../../lib/prices/access';
import { PricesTip } from './PricesTip';

// "Change prices" (add-service-prices tasks 9.1 – 9.3, 9.7, 9.8 · spec "Changing prices edits a whole grid from
// a chosen date", "A simple service shows a barber price row", "Copy and withdraw are offered" · AD-CMP-13 ·
// P2.PRC.02 / 04 · owner SP1 = C, SP6 = C · AD-FORM-02 / 04 / 07 / 08 · AD-CONF-01 / 02): the shared
// `PriceGridEditor` with "Change prices from" (default tomorrow, today the earliest), the cells of the grid
// effective on that date, the barber rows of P1.EMP.09 for a simple service in the shop, and "Copy from
// branch…". Save sends one PUT with every cell; two confirmations ask first when it would stop a price that
// is sold today (SP6) or a copy would end a price of this branch's grid (SP1). The server's answer is the
// truth: its grid and its warnings are shown after the call.

export interface PriceEditResult {
  readonly warnings: readonly WarningDto[];
}

export interface PriceGridEditProps {
  readonly serviceId: string;
  readonly service: ServiceDto;
  readonly branch: GridBranch;
  /** Every branch of the service the caller's price code covers, for the names. */
  readonly branches: readonly GridBranch[];
  readonly location: GridLocation;
  readonly mode: 'simple' | 'options';
  readonly groups: PriceGridGroups;
  readonly map: VariantMap;
  readonly defaultDurationMinutes: number;
  readonly today: string;
  readonly serviceName: string;
  /** The label of a cell in a confirmation: the barber, the variant or the service. */
  readonly labelOf: (cell: PriceCellDto) => string;
  readonly userId: string;
  readonly onClose: (result?: PriceEditResult) => void;
}

type Confirm =
  | {
      readonly kind: 'stop';
      readonly cells: readonly PriceCellDto[];
      readonly wire: PriceCellDto[];
    }
  | {
      readonly kind: 'copy';
      readonly source: GridBranch;
      readonly ending: readonly PriceCellDto[];
    };

const EMPTY: EditorGrid = { cells: [], barbers: [] };

/** The text of a field error under its cell: the `error.<code>` of the API's `errors[]`. */
function fieldKey(field: string): number | null {
  const match = /^cells(?:\[|\.)(\d+)/.exec(field);
  return match === null ? null : Number(match[1]);
}

export function PriceGridEdit(props: PriceGridEditProps) {
  const { serviceId, service, branch, location, mode, groups, map, today, labelOf } = props;
  const t = useTranslations('prices');
  const all = useTranslations();
  const { locale, profile } = useFormat('PriceGridEdit');
  const access = usePriceAccess();
  const client = useQueryClient();
  const [date, setDate] = useState<string>(() => nextBusinessDate(today));
  const simple = mode === 'simple';
  const shop = location === 'shop';
  const place = location === 'shop' ? 'shop' : 'home';
  const identity = `${serviceId}|${branch.id}|${location}|${date}`;

  const loaded = usePriceGrid(serviceId, branch.id, place, date);
  const sold = usePriceGrid(serviceId, branch.id, place, null);
  const pickable = usePickableEmployees(branch.id, date, simple && shop);
  const save = useSetPrices(serviceId);
  const copy = useCopyPrices(serviceId);

  const [edit, setEdit] = useState<{ readonly identity: string; readonly grid: EditorGrid | null }>(
    { identity, grid: null },
  );
  const [refusal, setRefusal] = useState<Pick<Problem, 'code' | 'request_id'> | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, string>>>({});
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [sending, setSending] = useState(false);

  const stored: EditorGrid =
    loaded.data === undefined ? EMPTY : toEditorGrid(loaded.data.cells, map);
  const current = edit.identity === identity && edit.grid !== null ? edit.grid : stored;
  const dirty = edit.identity === identity && edit.grid !== null;
  useUnsavedChanges(dirty);
  const change = (next: EditorGrid) => {
    setRefusal(null);
    setFieldErrors({});
    setEdit({ identity, grid: next });
  };

  const inherited =
    loaded.data === undefined
      ? []
      : toEditorGrid(
          loaded.data.cells
            .filter((cell) => cell.inherited_from_branch === true)
            .map((cell) => ({ ...cell, inherited_from_branch: false })),
          map,
        ).cells;
  const people = pickable.data ?? [];
  const barbers = people.map((person) => ({
    id: person.id,
    name: { mm: person.name_mm, en: person.name_en },
  }));
  const listed = new Set(people.map((person) => person.id));

  // The branches "Copy from branch…" offers: sold, covered by `price.update`, with a current Shop price.
  const candidates = service.branches.filter(
    (row) => row.sold && row.branch_id !== branch.id && access.canUpdate(row.branch_id),
  );
  const sources = useQueries({
    queries: candidates.map((row) => ({
      queryKey: priceKeys.grid(serviceId, row.branch_id, 'shop', 'today'),
      queryFn: () => fetchPriceGrid(serviceId, row.branch_id, 'shop', null),
      staleTime: 0,
    })),
  });
  const offered = props.branches.filter((option) =>
    candidates.some(
      (row, index) =>
        row.branch_id === option.id &&
        (sources[index]?.data?.cells ?? []).some((cell) => cell.price_amount !== null),
    ),
  );

  const describe = (cell: PriceCellDto) =>
    t('confirm.item', {
      name: labelOf(cell),
      price: formatMoney(moneyFromWire(cell.price_amount ?? 0), { locale, profile }),
    });

  const refuse = (error: unknown, origins: readonly string[]) => {
    const problem = screenProblem(error);
    const errors: Record<string, string> = {};
    for (const entry of problem.errors ?? []) {
      const index = fieldKey(entry.field);
      const origin = index === null ? undefined : origins[index];
      if (origin !== undefined) errors[origin] = all(errorMessageKey(entry.code));
    }
    setFieldErrors(errors);
    setRefusal(
      Object.keys(errors).length > 0
        ? null
        : { code: problem.code, request_id: problem.request_id },
    );
    // A collision means the grid under the editor changed: it is loaded again, the typed cells stay.
    if (problem.code === ErrorCode.PRICE_OVERLAP) {
      void client.invalidateQueries({ queryKey: priceKeys.service(serviceId) });
    }
  };

  const send = async (wire: { cells: PriceCellDto[]; origins: string[] }) => {
    setSending(true);
    try {
      const answer = await save.mutateAsync({
        branch_id: branch.id,
        location_type: LOCATION[place],
        effective_from: date,
        cells: wire.cells,
      });
      toast.success(t('toast.saved'));
      // A rise that reaches booked bookings is answered with their list (D-BKG-19); a save without any is not.
      props.onClose({ warnings: answer.warnings ?? [] });
    } catch (error) {
      refuse(error, wire.origins);
    } finally {
      setSending(false);
      setConfirm(null);
    }
  };

  // The barber rows decide which barber cells are sent: until the picker has answered nothing is sent.
  const pickerReady = !(simple && shop) || pickable.data !== undefined;
  const pickerProblem = pickable.isError ? screenProblem(pickable.error) : null;

  const submit = () => {
    const wire = toWire(current, map, listed, simple);
    const stopped = stoppedCells(
      sold.data?.cells ?? [],
      loaded.data?.cells ?? [],
      wire.cells,
      place,
    );
    if (stopped.length > 0) {
      setConfirm({ kind: 'stop', cells: stopped, wire: wire.cells });
      return;
    }
    void send(wire);
  };

  const runCopy = async (source: GridBranch) => {
    setSending(true);
    try {
      const answer = await copy.mutateAsync({
        from_branch_id: source.id,
        to_branch_id: branch.id,
        location_type: LOCATION[place],
        effective_from: date,
      });
      toast.success(t('toast.copied'));
      props.onClose({ warnings: answer.warnings ?? [] });
    } catch (error) {
      refuse(error, []);
    } finally {
      setSending(false);
      setConfirm(null);
    }
  };

  const startCopy = async (sourceId: string) => {
    const source = props.branches.find((option) => option.id === sourceId);
    if (source === undefined) return;
    setRefusal(null);
    try {
      const grid: PriceGridDto = await client.fetchQuery({
        queryKey: priceKeys.grid(serviceId, sourceId, place, 'today'),
        queryFn: () => fetchPriceGrid(serviceId, sourceId, place, null),
        staleTime: 0,
      });
      const ending = endingCells(loaded.data?.cells ?? [], grid.cells);
      if (ending.length === 0) await runCopy(source);
      else setConfirm({ kind: 'copy', source, ending });
    } catch (error) {
      refuse(error, []);
    }
  };

  const name = (row: GridBranch) => (locale === 'my' ? row.name_mm : (row.name_en ?? row.name_mm));
  const when = formatDate(date, { locale });
  let dialog = null;
  if (confirm?.kind === 'stop') {
    dialog = (
      <ConfirmDialog
        open
        title={t('stop.title', { date: when })}
        consequence={t('stop.consequence', { date: when })}
        confirmLabel={all('common.action.save')}
        onConfirm={() => send(toWire(current, map, listed, simple))}
        onCancel={() => setConfirm(null)}
      >
        <ul className="list-disc ps-5 text-sm" data-testid="stop-items">
          {confirm.cells.map((cell) => (
            <li key={wireKey(cell)}>
              {t('stop.item', {
                name: labelOf(cell),
                branch: name(branch),
                date: when,
              })}
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    );
  } else if (confirm?.kind === 'copy') {
    const { source, ending } = confirm;
    dialog = (
      <ConfirmDialog
        open
        title={t('copy.title', { branch: name(source) })}
        consequence={t('copy.consequence', { branch: name(branch), date: when })}
        confirmLabel={t('copy.confirm')}
        onConfirm={() => runCopy(source)}
        onCancel={() => setConfirm(null)}
      >
        <ul className="list-disc ps-5 text-sm" data-testid="copy-items">
          {ending.map((cell) => (
            <li key={wireKey(cell)}>
              <DataText>{describe(cell)}</DataText>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    );
  }

  if (loaded.data === undefined) return <Skeleton shape="row" count={4} />;

  return (
    <div className="flex flex-col gap-4" data-testid="price-edit">
      <PricesTip userId={props.userId} />
      {refusal === null && pickerProblem === null ? null : (
        <FormAlert
          problem={refusal ?? pickerProblem ?? { code: 'unknown', request_id: '' }}
          data-testid="price-alert"
        />
      )}
      <PriceGridEditor
        mode={mode}
        groups={groups}
        branches={[branch, ...offered]}
        branchId={branch.id}
        location={location}
        cells={current.cells}
        shopCells={inherited}
        barbers={simple && shop ? barbers : []}
        barberCells={current.barbers}
        cellErrors={fieldErrors}
        defaultDurationMinutes={props.defaultDurationMinutes}
        effectiveFrom={date}
        tabs={false}
        onChange={(cells) => change({ ...current, cells })}
        onBarberCellsChange={(cells) => change({ ...current, barbers: cells })}
        onEffectiveFromChange={(next) => {
          if (next !== null && next >= today && next !== date) setDate(next);
        }}
        {...(offered.length === 0 ? {} : { onCopyFromBranch: (id: string) => void startCopy(id) })}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={!dirty || sending || !pickerReady}
          onClick={submit}
          data-testid="price-save"
        >
          {all('common.action.save')}
        </Button>
        <Button onClick={() => props.onClose()} data-testid="price-cancel">
          {all('common.action.cancel')}
        </Button>
      </div>
      {dialog}
    </div>
  );
}
