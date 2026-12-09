'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type BookingDto,
  type Instant,
  type Problem,
  type RescheduleRequest,
  ErrorCode,
  BookingStatus,
  LocationType,
  localized,
  reschedulePreviewSchema,
} from '@point/shared';
import { Button, ErrorState, FormAlert, Skeleton } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { bookingKeys } from '../../lib/booking/booking.keys';
import { PLACE, type Place } from '../../lib/booking/form-values';
import { useBookableBarbers } from '../../lib/booking/queries';
import { useBooking } from '../../lib/booking/read.queries';
import {
  usePreviewReschedule,
  useReschedule,
  useRescheduleDates,
  useRescheduleSlots,
} from '../../lib/booking/reschedule.queries';
import { screenProblem } from '../../lib/pos/problem';
import { useCan } from '../../lib/session/grants';
import { MainQueryState } from '../../lib/session/main-query-state';
import { useMe } from '../../lib/session/use-me';
import { BarberSection } from './BarberSection';
import { DateTimeSection } from './DateTimeSection';
import { PlaceSection } from './PlaceSection';
import { ReschedulePreview } from './ReschedulePreview';
import { SlotTakenAlert } from './SlotTakenAlert';

// The reschedule screen (AD-BKG-04 · AD-BKG-07 · D-BKG-13 · add-booking-reschedule-cancel design D13 · P3.BKG.07 /
// 08 / 11 / 12): the booking at the top, then the Shop / Home control, the barber (read-only for the booked barber
// without `booking.update`), the date strip and the start times of this booking, and *Review* — the dry run with the
// booking now and as it would be. *Reschedule* sends P3.BKG.08 with the total the review showed and the
// `updated_at` the booking was read with. Answers: `slot_taken` → the nearest free times, `price_changed` → the
// review again from `context.preview`, `conflict` → Reload, `invalid_transition` → back to the detail.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

export function RescheduleScreen({ id }: Readonly<{ id: string }>) {
  const booking = useBooking(id);
  if (booking.data !== undefined) {
    return <Reschedule booking={booking.data} onReload={() => booking.refetch()} />;
  }
  if (booking.isError) {
    const { code, request_id } = screenProblem(booking.error);
    return (
      <MainQueryState error={booking.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => booking.refetch()}
        />
      </MainQueryState>
    );
  }
  return <Skeleton shape="text" count={5} />;
}

function Reschedule({
  booking,
  onReload,
}: Readonly<{ booking: BookingDto; onReload: () => Promise<unknown> }>) {
  const t = useTranslations('booking.reschedule');
  const tReload = useTranslations('settings.company');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const client = useQueryClient();
  const me = useMe().data;
  const can = useCan();
  const preview = usePreviewReschedule(booking.id);
  const confirm = useReschedule(booking.id);
  const branchId = booking.branch_id;
  // The booked barber without `booking.update` keeps the barber (D2: naming another one needs the code itself).
  const mayName = can('booking.update', { branchId });
  const barber = booking.booked_employee;
  const branch = me?.branches_in_scope.find((item) => item.id === branchId);
  const bookedPlace: Place = booking.location_type === LocationType.HOME ? PLACE.HOME : PLACE.SHOP;

  const [place, setPlace] = useState<Place>(bookedPlace);
  const [address, setAddress] = useState(booking.home_address ?? '');
  const [note, setNote] = useState(booking.home_address_note ?? '');
  const [employeeId, setEmployeeId] = useState(barber.id);
  const [date, setDate] = useState<string>(booking.business_date);
  const [startsAt, setStartsAt] = useState('');
  const [proposed, setProposed] = useState<ReturnType<typeof reschedulePreviewSchema.parse> | null>(
    null,
  );
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [nextFree, setNextFree] = useState<string[] | null>(null);
  const [conflict, setConflict] = useState(false);

  const home = place === PLACE.HOME;
  const ask = {
    ...(employeeId === barber.id ? {} : { employeeId }),
    ...(place === bookedPlace ? {} : { locationType: Number(place) }),
  };
  const dates = useRescheduleDates(booking.id, ask);
  const slots = useRescheduleSlots(booking.id, ask, date);
  const barbers = useBookableBarbers({
    branchId,
    date,
    serviceIds: booking.items.map((item) => item.service.id),
    home,
    enabled: mayName,
  });
  const names = useMemo(
    () =>
      new Map([
        [barber.id, barber.display_name],
        ...(barbers.data ?? []).map((item) => [item.id, item.display_name] as const),
      ]),
    [barber, barbers.data],
  );
  const options = mayName
    ? (barbers.data?.map((item) => ({ id: item.id, name: item.display_name })) ?? undefined)
    : [{ id: barber.id, name: barber.display_name }];

  // A changed choice makes the review stale: it is made again with the next *Review*.
  useEffect(() => {
    setProposed(null);
  }, [place, address, note, employeeId, startsAt]);

  const body = (): RescheduleRequest => ({
    starts_at: startsAt as Instant,
    expected_updated_at: booking.updated_at as Instant,
    ...(employeeId === barber.id ? {} : { booked_employee_id: employeeId }),
    ...(place === bookedPlace
      ? {}
      : { location_type: home ? LocationType.HOME : LocationType.BRANCH }),
    ...(home
      ? { home_address: address.trim(), home_address_note: note.trim() === '' ? null : note.trim() }
      : {}),
  });

  const refuse = async (error: unknown) => {
    if (!(error instanceof ApiProblem)) return setAlert(NO_ANSWER);
    const { problem } = error;
    if (problem.code === ErrorCode.CONFLICT) return setConflict(true);
    if (problem.code === 'invalid_transition') {
      await onReload();
      return router.replace(`/bookings/${booking.id}`);
    }
    if (problem.code === 'slot_taken') {
      const free = problem.errors?.[0]?.params?.next_free;
      setNextFree(
        Array.isArray(free) ? free.filter((x): x is string => typeof x === 'string') : [],
      );
      setProposed(null);
      return setAlert(null);
    }
    if (problem.code === 'price_changed') {
      const fresh = reschedulePreviewSchema.safeParse(problem.context?.preview);
      if (fresh.success) setProposed(fresh.data);
    }
    return setAlert(problem);
  };

  const review = async () => {
    setAlert(null);
    setNextFree(null);
    try {
      setProposed(await preview.mutateAsync(body()));
    } catch (error) {
      await refuse(error);
    }
  };

  const save = async () => {
    if (proposed === null) return;
    setAlert(null);
    try {
      await confirm.mutateAsync({
        ...body(),
        expected_total_amount: proposed.proposed.total_amount,
      });
      router.replace(`/bookings/${booking.id}`);
    } catch (error) {
      await refuse(error);
    }
  };

  // Only a BOOKED booking moves: anything else goes back to its detail.
  const settled = booking.status !== BookingStatus.BOOKED;
  useEffect(() => {
    if (settled) router.replace(`/bookings/${booking.id}`);
  }, [settled, router, booking.id]);
  if (settled) return null;

  return (
    <div className="grid gap-6" data-testid="reschedule-screen">
      <p className="font-semibold" data-testid="reschedule-summary">
        {booking.customer_name} · {barber.display_name}
      </p>
      {conflict && (
        <div className="flex flex-wrap items-center gap-3" data-testid="reschedule-conflict">
          <FormAlert problem={{ code: ErrorCode.CONFLICT, request_id: '' }} />
          <Button
            onClick={async () => {
              setConflict(false);
              await onReload();
              await client.invalidateQueries({ queryKey: bookingKeys.all });
              setProposed(null);
            }}
            data-testid="reschedule-reload"
          >
            {tReload('reload')}
          </Button>
        </div>
      )}
      {alert === null ? null : <FormAlert problem={alert} data-testid="reschedule-alert" />}
      {nextFree === null ? null : (
        <SlotTakenAlert
          nextFree={nextFree}
          onPick={(picked) => {
            setNextFree(null);
            setDate(picked.slice(0, 10));
            setStartsAt(picked);
          }}
          onPickBarber={() => setNextFree(null)}
        />
      )}
      <PlaceSection
        branchName={branch === undefined ? '' : localized(branch, 'name', locale)}
        place={place}
        onPlace={(next) => {
          setPlace(next);
          setStartsAt('');
        }}
        address={address}
        onAddress={setAddress}
        note={note}
        onNote={setNote}
        transportFee={null}
      />
      <BarberSection
        options={options}
        value={employeeId}
        onChange={(next) => {
          setEmployeeId(next);
          setStartsAt('');
        }}
        selfOnly={!mayName}
        cleared={false}
      />
      <DateTimeSection
        ready
        dates={dates.data}
        slots={slots.data}
        date={date}
        onDate={(next) => {
          setDate(next);
          setStartsAt('');
        }}
        startsAt={startsAt}
        onStart={setStartsAt}
      />
      {proposed !== null && (
        <ReschedulePreview preview={proposed} barberName={(key) => names.get(key) ?? ''} />
      )}
      <div className="flex gap-2">
        {proposed === null || !proposed.available ? (
          <Button
            variant="primary"
            disabled={startsAt === ''}
            loading={preview.isPending}
            onClick={() => void review()}
            data-testid="reschedule-review-action"
          >
            {t('review')}
          </Button>
        ) : (
          <Button
            variant="primary"
            loading={confirm.isPending}
            onClick={() => void save()}
            data-testid="reschedule-confirm"
          >
            {t('confirm')}
          </Button>
        )}
      </div>
    </div>
  );
}
