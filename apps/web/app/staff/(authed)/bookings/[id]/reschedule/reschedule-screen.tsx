'use client';

import { useTranslations } from 'next-intl';

import { PageHeader } from '@point/ui';

import { RescheduleScreen as Reschedule } from '../../../../../../components/booking/RescheduleScreen';

// /bookings/[id]/reschedule as a full page (AD-BKG-04): the title is the screen's name (WCAG 2.4.2).
export function RescheduleScreen({ id }: Readonly<{ id: string }>) {
  const t = useTranslations('booking.reschedule');
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="reschedule-page">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      <Reschedule id={id} />
    </div>
  );
}
