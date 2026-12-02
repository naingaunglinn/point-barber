'use client';

import { useTranslations } from 'next-intl';

import { type PriceCellDto, type PriceGridDto, formatDate } from '@point/shared';
import {
  Button,
  type GridBranch,
  type GridLocation,
  PriceGridEditor,
  type PriceGridGroups,
  useFormat,
} from '@point/ui';

import { type VariantMap, toEditorGrid } from '../../lib/prices/grid-model';
import type { HistoryKey } from './PriceHistoryDrawer';

// The current grid and every scheduled grid, read-only, side by side from 768 px and stacked below it
// (add-service-prices task 8.3 · spec "The price page shows the current grid beside every scheduled grid" ·
// AD-CMP-13 · AD-FMT-01 / 02 · D-SVC-06 / 08). Each grid carries its start date; a scheduled grid carries
// "Withdraw" for a `price.delete` holder, the current one never does. A cell opens the history of its key.

export interface PriceGridScheduleProps {
  readonly grid: PriceGridDto;
  readonly branch: GridBranch;
  readonly location: GridLocation;
  readonly groups: PriceGridGroups;
  readonly mode: 'simple' | 'options';
  readonly map: VariantMap;
  readonly defaultDurationMinutes: number;
  /** Employee id → the name shown on a barber row. */
  readonly names: ReadonlyMap<string, string>;
  readonly canWithdraw: boolean;
  readonly onWithdraw: (effectiveFrom: string) => void;
  readonly onHistory: (cell: HistoryKey) => void;
}

interface Column {
  readonly key: string;
  readonly from: string | null;
  readonly cells: readonly PriceCellDto[];
  readonly scheduled: boolean;
}

export function PriceGridSchedule(props: PriceGridScheduleProps) {
  const { grid, branch, location, groups, mode, map, names, canWithdraw } = props;
  const t = useTranslations('prices');
  const { locale } = useFormat('PriceGridSchedule');
  const columns: readonly Column[] = [
    { key: 'current', from: grid.effective_from, cells: grid.cells, scheduled: false },
    ...grid.scheduled.map((entry) => ({
      key: entry.effective_from,
      from: entry.effective_from,
      cells: entry.cells,
      scheduled: true,
    })),
  ];

  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start" data-testid="price-schedule">
      {columns.map((column) => {
        const editor = toEditorGrid(column.cells, map);
        // A Home cell that inherits the shop price is the placeholder of an empty cell (D-SVC-06).
        const inherited = toEditorGrid(
          column.cells
            .filter((cell) => cell.inherited_from_branch === true)
            .map((cell) => ({ ...cell, inherited_from_branch: false })),
          map,
        ).cells;
        const ofBarbers = editor.barbers.map((cell) => ({
          id: cell.employeeId,
          name: { mm: names.get(cell.employeeId) ?? '—', en: names.get(cell.employeeId) ?? '—' },
        }));
        return (
          <section
            key={column.key}
            className="flex min-w-0 flex-1 flex-col gap-3 rounded-lg border border-border p-4"
            data-testid={column.scheduled ? `price-grid-${column.key}` : 'price-grid-current'}
            aria-label={
              column.scheduled && column.from !== null
                ? t('schedule.from', { date: formatDate(column.from, { locale }) })
                : t('schedule.current')
            }
          >
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">
                {column.scheduled ? t('schedule.scheduled') : t('schedule.current')}
              </h3>
              <span className="text-sm text-muted-foreground">
                {column.from === null
                  ? ''
                  : t('schedule.from', { date: formatDate(column.from, { locale }) })}
              </span>
              {column.scheduled && canWithdraw && column.from !== null ? (
                <Button
                  variant="ghost"
                  onClick={() => props.onWithdraw(column.from ?? '')}
                  data-testid={`withdraw-${column.key}`}
                >
                  {t('withdraw.action')}
                </Button>
              ) : null}
            </header>
            <PriceGridEditor
              mode={mode}
              groups={groups}
              branches={[branch]}
              branchId={branch.id}
              location={location}
              cells={editor.cells}
              shopCells={inherited}
              barbers={ofBarbers}
              barberCells={editor.barbers}
              defaultDurationMinutes={props.defaultDurationMinutes}
              tabs={false}
              readOnly
              onChange={() => undefined}
              onCellSelect={(cell) =>
                props.onHistory({
                  variantId:
                    cell.valueIds.length === 0
                      ? null
                      : (map.variantOf.get([...cell.valueIds].sort().join('|')) ?? null),
                  employeeId: cell.employeeId,
                })
              }
            />
          </section>
        );
      })}
    </div>
  );
}
