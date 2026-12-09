'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import type { Locale } from '@point/i18n';
import { EmployeeChip } from '@point/ui';

import type { ColumnEntry, ColumnModel } from '../../lib/calendar/day-model';
import type { Axis } from '../../lib/calendar/layout';
import { CalendarColumn, type ColumnActions } from './CalendarColumn';
import { NowLine } from './NowLine';
import { TimeAxis } from './TimeAxis';

// The grid of the Day view (AD-CAL-01 · AD-VIS-12 · AD-LAY-05 · design D7): the time axis on the left, one
// column per employee under its header (the display name, no avatar without a photo), the current-time line over
// the columns on today's date. From 768 px every column shows, min width 160 px, the card scrolling sideways with
// the axis and the headers kept in view (sticky). A row is 1.5 rem so zoom and the large-font setting scale it
// (AD-A11Y-05).

const AXIS_WIDTH = '4.5rem';
const MIN_COLUMN = '10rem';

export function CalendarGrid({
  axis,
  columns,
  locale,
  nowMinute,
  nowColumn,
  heading,
  actions,
  slotLayer,
}: Readonly<{
  axis: Axis;
  columns: readonly ColumnModel[];
  locale: Locale;
  /** Minutes from midnight of the date on screen; null when the date is not today. */
  nowMinute: number | null;
  /** The one column the line crosses (0 = the first shown); every column when absent — the Week view draws it on today's column only. */
  nowColumn?: number;
  /** The header of a column; the employee's chip when absent (the Week view heads its columns by date). */
  heading?: (model: ColumnModel) => ReactNode;
  actions?: (entry: ColumnEntry) => ColumnActions;
  /** The slot layer of one column (part B3). */
  slotLayer?: (model: ColumnModel) => ReactNode;
}>) {
  const t = useTranslations('calendar');
  const template = `${AXIS_WIDTH} repeat(${columns.length}, minmax(${MIN_COLUMN}, 1fr))`;
  return (
    <div
      data-testid="calendar-grid"
      className="overflow-x-auto rounded-lg border border-border bg-card"
      style={{ ['--calendar-row' as string]: '1.5rem' }}
    >
      <div className="grid min-w-max sm:min-w-0" style={{ gridTemplateColumns: template }}>
        <div className="sticky top-0 start-0 z-30 border-b border-border bg-card" />
        {columns.map((model) => {
          const { column } = model;
          return (
            <div
              key={model.key ?? column.employee_id}
              data-slot="calendar-column-header"
              className="sticky top-0 z-20 border-b border-s border-border bg-card p-2"
            >
              {heading !== undefined ? (
                heading(model)
              ) : column.display_name === null ? (
                <span className="text-sm font-semibold text-muted-foreground">
                  {t('column.unassigned')}
                </span>
              ) : (
                <EmployeeChip
                  name={column.display_name}
                  {...(column.photo_url === null ? {} : { photoUrl: column.photo_url })}
                />
              )}
            </div>
          );
        })}
        <div className="sticky start-0 z-10 border-e border-border bg-card">
          <TimeAxis axis={axis} locale={locale} />
        </div>
        {columns.map((model) => (
          <CalendarColumn
            key={model.key ?? model.column.employee_id}
            model={model}
            axis={axis}
            locale={locale}
            {...(actions === undefined ? {} : { actions })}
          >
            {slotLayer?.(model)}
          </CalendarColumn>
        ))}
        {nowMinute === null ? null : (
          <div
            className="pointer-events-none relative"
            style={{
              gridColumn:
                nowColumn === undefined ? '2 / -1' : `${nowColumn + 2} / ${nowColumn + 3}`,
              gridRow: 2,
              height: 0,
            }}
          >
            <NowLine axis={axis} minute={nowMinute} />
          </div>
        )}
      </div>
    </div>
  );
}
