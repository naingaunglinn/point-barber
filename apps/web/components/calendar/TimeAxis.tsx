'use client';

import type { Locale } from '@point/i18n';
import { formatTime } from '@point/shared';

import { type Axis, hourMarks, rowsOf, timeLabel } from '../../lib/calendar/layout';

// The time axis of the Day view (AD-CAL-01 · D-PLT-05): one label per whole hour in 12-hour time (`9:00 AM`),
// positioned in rows of the slot interval. Data comes in as props, so the Week and Barber views of #86 reuse it.

export function TimeAxis({ axis, locale }: Readonly<{ axis: Axis; locale: Locale }>) {
  return (
    <div
      data-slot="calendar-time-axis"
      aria-hidden
      className="relative"
      style={{ height: `calc(var(--calendar-row) * ${axis.rows})` }}
    >
      {hourMarks(axis).map((minute) => (
        <span
          key={minute}
          data-hour={timeLabel(minute)}
          className="absolute end-1 -translate-y-1/2 text-xs text-muted-foreground first:translate-y-0"
          style={{
            top: `calc(var(--calendar-row) * ${rowsOf({ start: minute, end: minute }, axis).row})`,
          }}
        >
          {formatTime(timeLabel(minute), { locale })}
        </span>
      ))}
    </div>
  );
}
