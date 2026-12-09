'use client';

import type { ReactNode } from 'react';

import type { Locale } from '@point/i18n';

import type { ColumnEntry, ColumnModel } from '../../lib/calendar/day-model';
import { type Axis, lanesOf, rowsOf } from '../../lib/calendar/layout';
import { AwayBlock } from './AwayBlock';
import { BookingBlock } from './BookingBlock';
import { LeaveBlock } from './LeaveBlock';
import { OffShiftLayer } from './OffShiftLayer';
import { ShiftLabels } from './ShiftLabels';

// One employee's column of the Day view (AD-CAL-01 · design D5 · D7): the off-shift hatch, then the leave blocks,
// booking blocks and "At branch" blocks side by side in lanes where they overlap (D-BKG-19). Everything comes in
// as props — the model of the column, the axis and what a tap does — so #86's Week and Barber views reuse it.

export interface ColumnActions {
  /** A tap on a booking block; absent = not interactive (`canOpen` is false). */
  readonly openBooking?: ((entry: Extract<ColumnEntry, { kind: 'booking' }>) => void) | undefined;
  /** A tap on an "At branch" block; absent = not interactive (a redacted booking, or no right to read it). */
  readonly openAway?: ((entry: Extract<ColumnEntry, { kind: 'away' }>) => void) | undefined;
}

export function CalendarColumn({
  model,
  axis,
  locale,
  actions,
  children,
}: Readonly<{
  model: ColumnModel;
  axis: Axis;
  locale: Locale;
  actions?: (entry: ColumnEntry) => ColumnActions;
  /** The slot layer of the column (add-booking-calendar part B3). */
  children?: ReactNode;
}>) {
  const placed = lanesOf([...model.entries]);
  return (
    <div
      data-slot="calendar-column"
      data-employee={model.column.employee_id}
      {...(model.date === undefined ? {} : { 'data-date': model.date })}
      className="relative border-s border-border"
      style={{ height: `calc(var(--calendar-row) * ${axis.rows})` }}
    >
      {model.offShift === false ? null : (
        <OffShiftLayer axis={axis} shiftSpans={model.shiftSpans} />
      )}
      {model.shiftLabels === undefined ? null : (
        <ShiftLabels axis={axis} labels={model.shiftLabels} />
      )}
      {children}
      {placed.map(({ item: entry, lane, lanes }) => {
        const { row, rows } = rowsOf(entry, axis);
        const handlers = actions?.(entry) ?? {};
        return (
          <div
            key={entry.key}
            data-testid="column-entry"
            data-kind={entry.kind}
            className="absolute p-px"
            style={{
              top: `calc(var(--calendar-row) * ${row})`,
              height: `calc(var(--calendar-row) * ${rows})`,
              insetInlineStart: `${(lane / lanes) * 100}%`,
              width: `${100 / lanes}%`,
            }}
          >
            {entry.kind === 'booking' ? (
              <BookingBlock
                item={entry.item}
                locale={locale}
                branchName={entry.branchName}
                onOpen={
                  handlers.openBooking === undefined
                    ? undefined
                    : () => handlers.openBooking?.(entry)
                }
              />
            ) : entry.kind === 'away' ? (
              <AwayBlock
                branchName={entry.branchName}
                onOpen={
                  handlers.openAway === undefined ? undefined : () => handlers.openAway?.(entry)
                }
              />
            ) : (
              <LeaveBlock label={entry.label} pending={entry.pending} />
            )}
          </div>
        );
      })}
    </div>
  );
}
