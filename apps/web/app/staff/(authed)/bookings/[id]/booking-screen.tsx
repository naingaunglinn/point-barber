'use client';

import { useTranslations } from 'next-intl';

import { PageHeader } from '@point/ui';

import { BookingDetailView } from '../../../../../components/booking/BookingDetailView';

// /bookings/[id] — a booking as a full page (AD-BKG-03 · AD-DET-01): the title is the screen's name (WCAG 2.4.2),
// the booking below it.
export function BookingScreen({ id }: Readonly<{ id: string }>) {
  const t = useTranslations('booking.detail');
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="booking-screen">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      <BookingDetailView id={id} />
    </div>
  );
}
