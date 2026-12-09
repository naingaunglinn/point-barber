'use client';

import type { ReactNode } from 'react';

import type { Locale } from '@point/i18n';
import type { BusinessDate } from '@point/shared';

import type { ColumnEntry, ColumnModel, DayModel } from '../../lib/calendar/day-model';
import type { ColumnActions } from './CalendarColumn';
import { RangeGrid } from './RangeGrid';

// The Week view (add-booking-calendar-views design D3 · AD-CAL-06): one employee at the branch, 7 day columns
// Monday – Sunday, each drawn with #37's `CalendarColumn` — the shifts at the branch hatched around, leave, booking
// and "At branch" blocks — over one axis, from one feed request and one roster request. A free slot takes the tap
// of the Day view's slot layer.

export function WeekView(
  props: Readonly<{
    model: DayModel;
    locale: Locale;
    today: BusinessDate;
    nowMinute: number;
    actions?: (entry: ColumnEntry) => ColumnActions;
    slotLayer?: (column: ColumnModel) => ReactNode;
  }>,
) {
  return (
    <div data-testid="week-view">
      <RangeGrid {...props} />
    </div>
  );
}
