'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { type Locale } from '@point/i18n';
import {
  type E164,
  type Instant,
  formatDate,
  formatMoney,
  formatTime,
  formatTimeRange,
  localized,
  moneyFromWire,
  todayMmt,
} from '@point/shared';
import {
  ALL_BRANCHES,
  Drawer,
  type FieldError,
  type PhoneValue,
  fieldErrorOf,
  useAppForm,
  useFormat,
  useNow,
  useTextField,
} from '@point/ui';

import { BOOKING_NEW_KEY, type BookingPrefill } from '../../lib/booking/address';
import {
  itemKey,
  useAvailabilityDates,
  useAvailabilitySlots,
} from '../../lib/booking/availability.queries';
import {
  type BookingFormValues,
  PLACE,
  bookingFormSchema,
  emptyBookingValues,
} from '../../lib/booking/form-values';
import {
  quoteRequestOf,
  quoteTotal,
  useBookableBarbers,
  useBookingQuote,
  useBookingServices,
  usePhoneLookup,
} from '../../lib/booking/queries';
import { useCategories } from '../../lib/pos/queries';
import { useBranch } from '../../lib/session/branch';
import { useCan } from '../../lib/session/grants';
import { useMe } from '../../lib/session/use-me';
import { BarberSection } from './BarberSection';
import { CustomerSection } from './CustomerSection';
import { DateTimeSection } from './DateTimeSection';
import { PlaceSection } from './PlaceSection';
import { ServicesSection } from './ServicesSection';

// The New booking drawer (AD-BKG-01 · AD-FORM-04 / 07 / 08 · AD-NAV-06 · add-staff-booking spec "The booking
// drawer creates a staff booking in the order of AD-BKG-01" · design D12): one scrollable `Drawer` — a
// full-screen sheet below 768 px — at `?drawer=booking:new`, with react-hook-form and the shared schema. The
// sections are in the order of AD-BKG-01: phone, name, branch and Shop / Home, barber, services, date and
// time; the summary — date, start – end, total — is the sticky footer. The branch is the page's
// context; with "All branches" chosen it is the user's default branch (AD-NAV-04).
export interface BookingDrawerProps {
  readonly prefill?: BookingPrefill;
  readonly onClose: () => void;
}

export function BookingDrawer({ prefill = {}, onClose }: BookingDrawerProps) {
  const t = useTranslations('booking.drawer');
  const locale = useLocale() as Locale;
  const format = useFormat('BookingDrawer');
  const now = useNow();
  const today = todayMmt(now);
  const me = useMe().data;
  const { branchId: context, startBranch } = useBranch();
  const can = useCan();
  const branchId = context === ALL_BRANCHES ? startBranch?.id : context;
  const branch = me?.branches_in_scope.find((item) => item.id === branchId);
  // Only a holder of `booking.create` for the branch books for someone else (owner #9 · P3-RULE-11).
  const selfOnly = branchId === undefined || !can('booking.create', { branchId });
  const self = me?.employee;

  const form = useAppForm<BookingFormValues, unknown>(bookingFormSchema(branchId ?? ''), {
    defaultValues: emptyBookingValues(
      today,
      selfOnly ? (self?.id ?? '') : (prefill.employeeId ?? ''),
      prefill.startsAt ?? '',
    ),
  });
  const phone = useTextField(form, 'phone');
  const name = useTextField(form, 'customer_name');
  const address = useTextField(form, 'home_address');
  const note = useTextField(form, 'home_address_note');
  const values = form.watch();
  const errors = form.formState.errors;
  const errorOf = (field: keyof BookingFormValues, value: string): FieldError | undefined => {
    const error = fieldErrorOf(errors, field);
    return error?.code === 'invalid_type' && value === '' ? { code: 'required' } : error;
  };
  const { setValue } = form;

  // 7.2 — the customer of the typed phone; the name follows the customer until the staff edits it.
  const [e164, setE164] = useState<E164 | null>(null);
  const lookup = usePhoneLookup(e164);
  const nameEdited = useRef(false);
  const prefilled = useRef('');
  useEffect(() => {
    if (nameEdited.current) return;
    const next = lookup.kind === 'existing' ? lookup.customer.name : '';
    if (next !== prefilled.current) {
      prefilled.current = next;
      setValue('customer_name', next);
    }
  }, [lookup, setValue]);

  // 7.3 — the barbers of the branch for the chosen items, the date and the place.
  const home = values.place === PLACE.HOME;
  const barbers = useBookableBarbers({
    branchId,
    date: values.date,
    serviceIds: values.items.map((item) => item.service_id),
    home,
    enabled: !selfOnly,
  });
  const barberOptions =
    self === undefined
      ? undefined
      : selfOnly
        ? [{ id: self.id, name: localized(self, 'name', locale) }]
        : barbers.data?.map((item) => ({ id: item.id, name: item.display_name }));
  const [cleared, setCleared] = useState(false);
  useEffect(() => {
    if (selfOnly || barberOptions === undefined || values.employee_id === '') return;
    if (!barberOptions.some((option) => option.id === values.employee_id)) {
      setValue('employee_id', '', { shouldDirty: true });
      setCleared(true);
    }
  }, [selfOnly, barberOptions, values.employee_id, setValue]);

  // 7.4 — the services of the branch and the quote of the chosen items: prices, buffers, the transport fee.
  const services = useBookingServices(branchId);
  const categories = useCategories();
  const quote = useBookingQuote(
    quoteRequestOf({
      branchId,
      home,
      date: values.date,
      employeeId: values.employee_id,
      items: values.items,
    }),
  );
  const total = quote.data === undefined ? null : quoteTotal(quote.data);
  const fee =
    home && quote.data !== undefined ? moneyFromWire(quote.data.transport_fee_amount) : null;

  // 7.5 — the days and the start times the availability function offers.
  const ask = {
    branchId,
    home,
    items: values.items.map(itemKey),
    employeeId: values.employee_id,
  };
  const dates = useAvailabilityDates(ask);
  const slots = useAvailabilitySlots(ask, values.date);
  const chosen = slots.data?.slots.find((slot) => slot.starts_at === values.starts_at);

  const time =
    values.starts_at === ''
      ? null
      : chosen === undefined
        ? formatTime(values.starts_at, format)
        : formatTimeRange(chosen.starts_at, chosen.ends_at, format);
  const summary = [
    formatDate(values.date, format),
    time,
    total === null ? null : formatMoney(total, format),
  ]
    .filter((part) => part !== null)
    .join(' · ');

  return (
    <Drawer
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('title')}
      urlKey={BOOKING_NEW_KEY}
      dirty={form.formState.isDirty}
      footer={
        <p className="font-numeric font-semibold" data-testid="booking-summary">
          {summary}
        </p>
      }
    >
      <form
        noValidate
        className="grid gap-6"
        data-testid="booking-drawer"
        onSubmit={(event) => event.preventDefault()}
      >
        <CustomerSection
          phone={phone.value}
          onPhone={(next: PhoneValue) => {
            phone.onChange(next.raw);
            // A number that stops being valid ends the lookup; a complete one starts it (onPhoneComplete).
            if (next.e164 === null) setE164(null);
          }}
          onPhoneComplete={setE164}
          phoneError={errorOf('phone', phone.value)}
          lookup={lookup}
          name={name.value}
          onName={(next) => {
            nameEdited.current = true;
            name.onChange(next);
          }}
          nameError={errorOf('customer_name', name.value)}
        />
        <PlaceSection
          branchName={branch === undefined ? '' : localized(branch, 'name', locale)}
          place={values.place}
          onPlace={(next) => setValue('place', next, { shouldDirty: true })}
          address={address.value}
          onAddress={address.onChange}
          addressError={errorOf('home_address', address.value)}
          note={note.value}
          onNote={note.onChange}
          noteError={errorOf('home_address_note', note.value)}
          transportFee={fee}
        />
        <BarberSection
          options={barberOptions}
          value={values.employee_id}
          onChange={(id) => {
            setCleared(false);
            setValue('employee_id', id, { shouldDirty: true });
          }}
          error={errorOf('employee_id', values.employee_id)}
          selfOnly={selfOnly}
          cleared={cleared}
        />
        <ServicesSection
          items={values.items}
          onChange={(items) => setValue('items', items, { shouldDirty: true })}
          services={services.data}
          categories={categories.data}
          quote={quote.data?.items}
          branchId={branchId}
          home={home}
          date={values.date}
          error={fieldErrorOf(errors, 'items')}
        />
        <DateTimeSection
          ready={values.employee_id !== '' && values.items.length > 0}
          dates={dates.data}
          slots={slots.data}
          date={values.date}
          onDate={(date) => {
            setValue('date', date, { shouldDirty: true });
            setValue('starts_at', '', { shouldDirty: true });
          }}
          startsAt={values.starts_at}
          onStart={(startsAt) => setValue('starts_at', startsAt, { shouldDirty: true })}
          error={errorOf('starts_at', values.starts_at)}
        />
      </form>
    </Drawer>
  );
}
