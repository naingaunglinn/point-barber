'use client';

import { cn } from 'cn';
import { type AvailabilityDate, formatDate, formatWeekday } from '@point/shared';
import { Skeleton, useFormat } from '@point/ui';
import { useTranslations } from 'next-intl';

// The staff date strip (AD-BKG-01 6 · P2.AVL.01 · P2-RULE-10 · add-staff-booking task 7.5): the days of the
// advance window as chips — `available` days can be chosen, a `full` or `closed` day is dimmed, says so and
// cannot. The day is shown as its weekday and number; the full date is the chip's name for a screen reader.

const DAY = /^\d{4}-\d{2}-(\d{2})$/;

/** ISO weekday (1 Mon … 7 Sun) of a business date. */
function isoWeekday(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export interface DateStripProps {
  /** undefined while the days load. */
  readonly dates: readonly AvailabilityDate[] | undefined;
  readonly value: string;
  readonly onChange: (date: string) => void;
}

export function DateStrip({ dates, value, onChange }: DateStripProps) {
  const t = useTranslations('booking.drawer.date');
  const format = useFormat('DateStrip');
  if (dates === undefined) return <Skeleton shape="text" count={2} />;
  return (
    <ul className="flex gap-2 overflow-x-auto pb-1" data-testid="booking-date-strip">
      {dates.map((day) => {
        const chosen = day.date === value;
        const open = day.state === 'available';
        return (
          <li key={day.date} className="shrink-0">
            <button
              type="button"
              disabled={!open}
              aria-pressed={chosen}
              aria-label={`${formatDate(day.date, format)}${open ? '' : ` — ${t(`state.${day.state}`)}`}`}
              data-testid={`booking-date-${day.date}`}
              data-state={day.state}
              onClick={() => onChange(day.date)}
              className={cn(
                'flex min-h-14 min-w-14 flex-col items-center justify-center rounded-md border px-2 text-sm',
                chosen
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border hover:bg-muted',
                !open && 'opacity-50',
              )}
            >
              <span className="text-xs">{formatWeekday(isoWeekday(day.date), format)}</span>
              <span className="font-numeric font-semibold">{DAY.exec(day.date)?.[1]}</span>
              {!open && <span className="text-xs">{t(`state.${day.state}`)}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
