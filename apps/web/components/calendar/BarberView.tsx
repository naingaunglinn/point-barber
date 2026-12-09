'use client';

import type { ReactNode } from 'react';

import type { Locale } from '@point/i18n';
import type { BusinessDate } from '@point/shared';

import type { ColumnEntry, ColumnModel, DayModel } from '../../lib/calendar/day-model';
import type { ColumnActions } from './CalendarColumn';
import { RangeGrid } from './RangeGrid';

// The Barber view (add-booking-calendar-views design D4 · AD-CAL-06 · AD-CAL-03 · P1-RULE-05): one employee across
// all branches for a day or a week. Each shift and each booking block carries its branch; a redacted booking is
// the hatched, not interactive "At branch" block of #37; no off-shift hatching (there is no viewed branch, and
// so no slot layer — nothing is booked from here).

export function BarberView(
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
    <div data-testid="barber-view">
      <RangeGrid {...props} />
    </div>
  );
}
