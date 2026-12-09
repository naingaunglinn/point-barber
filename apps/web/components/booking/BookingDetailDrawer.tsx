'use client';

import { useTranslations } from 'next-intl';

import { Drawer } from '@point/ui';

import { bookingDrawerKey } from '../../lib/booking/address';
import { BookingDetailView } from './BookingDetailView';

// The booking detail as a drawer over the page the user is on (`?drawer=booking:<id>` — AD-NAV-06 · AD-LIST-03 ·
// add-staff-booking design D12): the calendar of #37, the global search and a notification open it; Back closes
// it first. The same detail as `/bookings/<id>`.

export function BookingDetailDrawer({
  id,
  onClose,
}: Readonly<{ id: string; onClose: () => void }>) {
  const t = useTranslations('booking.detail');
  return (
    <Drawer
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('title')}
      urlKey={bookingDrawerKey(id)}
    >
      <BookingDetailView id={id} />
    </Drawer>
  );
}
