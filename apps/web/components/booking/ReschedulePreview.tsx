'use client';

import { useTranslations } from 'next-intl';

import {
  type ReschedulePreviewDto,
  LocationType,
  formatDate,
  formatMoney,
  formatTimeRange,
  moneyFromWire,
} from '@point/shared';
import { DataText, useFormat } from '@point/ui';

// The review step of the reschedule (AD-BKG-04 · design D13 · P3.BKG.07 · RC-1 ★): the booking now and as it would
// be side by side — date, time, barber, place, total — and one line saying what the price does, chosen by
// `price_change.reason`. A proposed time that is not free says why instead of offering the confirm.

const PRICE_KEY = {
  time_only: 'timeOnly',
  items_changed: 'itemsChanged',
  barber_or_location_changed: 'barberOrLocation',
} as const;

export interface ReschedulePreviewProps {
  readonly preview: ReschedulePreviewDto;
  /** Names of the barbers by id (the current and the proposed one). */
  readonly barberName: (id: string) => string;
}

export function ReschedulePreview({ preview, barberName }: ReschedulePreviewProps) {
  const t = useTranslations('booking.reschedule');
  const tPlace = useTranslations('booking.drawer.place');
  const tError = useTranslations('error');
  const format = useFormat('ReschedulePreview');
  const place = (type: number) => (type === LocationType.HOME ? tPlace('home') : tPlace('shop'));
  const column = (
    title: string,
    id: string,
    side: ReschedulePreviewDto['current'] | ReschedulePreviewDto['proposed'],
  ) => (
    <section className="grid gap-1" data-testid={`reschedule-${id}`}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="font-numeric">
        {formatDate(side.starts_at, format)} ·{' '}
        {formatTimeRange(side.starts_at, side.ends_at, format)}
      </p>
      <p>
        <DataText>{barberName(side.booked_employee_id)}</DataText> · {place(side.location_type)}
      </p>
      <p className="font-numeric font-semibold">
        {formatMoney(moneyFromWire(side.total_amount), format)}
      </p>
    </section>
  );
  return (
    <div className="grid gap-4" data-testid="reschedule-review">
      <div className="grid gap-4 md:grid-cols-2">
        {column(t('now'), 'now', preview.current)}
        {column(t('new'), 'new', preview.proposed)}
      </div>
      {preview.available ? (
        <p className="text-sm" data-testid="reschedule-price">
          {t(`price.${PRICE_KEY[preview.price_change.reason]}`)}
        </p>
      ) : (
        <p className="text-sm text-destructive" role="alert" data-testid="reschedule-unavailable">
          {preview.unavailable_reason === null
            ? tError('slot_taken')
            : tError(preview.unavailable_reason)}
        </p>
      )}
    </div>
  );
}
