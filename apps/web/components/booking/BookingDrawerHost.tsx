'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { ALL_BRANCHES } from '@point/ui';

import { newBookingInAddress, withoutBookingDrawer } from '../../lib/booking/address';
import { useBranch } from '../../lib/session/branch';
import { BookingDrawer } from './BookingDrawer';

// Opens the booking drawers over whichever staff page the address names them on (AD-NAV-06 · add-staff-booking
// design D12): `?drawer=booking:new[&employee=&starts_at=]` — a link, the calendar of #37 or *New booking* — so
// the drawer is mounted once, in the signed-in area, and every page reaches it through the address. Closing it
// takes the drawer's parameters out of the address and keeps the page's own.

export function BookingDrawerHost() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const { branchId, startBranch } = useBranch();
  const prefill = newBookingInAddress(params);
  // Nothing to book at: a user with no branch in scope never gets the drawer.
  if (prefill === null || (branchId === ALL_BRANCHES && startBranch === null)) return null;
  const close = () =>
    router.replace(withoutBookingDrawer({ pathname, search: `?${params.toString()}` }));
  // After a save the detail opens as its own page (`/bookings/<id>` — AD-BKG-03, the page of group 8).
  const saved = (booking: { readonly id: string }) => router.push(`/bookings/${booking.id}`);
  return (
    <BookingDrawer
      key={JSON.stringify(prefill)}
      prefill={prefill}
      onClose={close}
      onSaved={saved}
    />
  );
}
