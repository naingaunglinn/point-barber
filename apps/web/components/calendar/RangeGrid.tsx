'use client';

import type { ReactNode } from 'react';

import type { Locale } from '@point/i18n';
import { type BusinessDate, formatDate } from '@point/shared';

import type { ColumnEntry, ColumnModel, DayModel } from '../../lib/calendar/day-model';
import { CalendarGrid } from './CalendarGrid';
import type { ColumnActions } from './CalendarColumn';

// One employee over several dates, a column per date (add-booking-calendar-views design D3 · D4 · AD-CAL-06): the
// Week view and the Barber view draw it; each column is #37's `CalendarColumn`, headed by its date, over one axis.
// The current-time line crosses today's column only.

export function RangeGrid({
  model,
  locale,
  today,
  nowMinute,
  actions,
  slotLayer,
}: Readonly<{
  model: DayModel;
  locale: Locale;
  today: BusinessDate;
  nowMinute: number;
  actions?: (entry: ColumnEntry) => ColumnActions;
  slotLayer?: (column: ColumnModel) => ReactNode;
}>) {
  if (model.axis === null) return null;
  const todayIndex = model.columns.findIndex((column) => column.date === today);
  return (
    <CalendarGrid
      axis={model.axis}
      columns={model.columns}
      locale={locale}
      nowMinute={todayIndex === -1 ? null : nowMinute}
      {...(todayIndex === -1 ? {} : { nowColumn: todayIndex })}
      heading={(column) => (
        <span
          data-testid="range-heading"
          data-date={column.date}
          className="text-sm font-semibold"
        >
          {column.date === undefined ? '' : formatDate(column.date, { locale, weekday: true })}
        </span>
      )}
      {...(actions === undefined ? {} : { actions })}
      {...(slotLayer === undefined ? {} : { slotLayer })}
    />
  );
}
