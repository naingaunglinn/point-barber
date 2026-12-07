'use client';

import type { E164 } from '@point/shared';
import { type Locale } from '@point/i18n';
import { moneyFromWire, localized, todayMmt } from '@point/shared';
import {
  ALL_BRANCHES,
  Drawer,
  type FieldError,
  type PhoneValue,
  fieldErrorOf,
  useAppForm,
  useNow,
  useTextField,
} from '@point/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { BOOKING_NEW_KEY, type BookingPrefill } from '../../lib/booking/address';
import {
  type BookingFormValues,
  PLACE,
  bookingFormSchema,
  emptyBookingValues,
} from '../../lib/booking/form-values';
import {
  quoteRequestOf,
  useBookableBarbers,
  useBookingQuote,
  usePhoneLookup,
} from '../../lib/booking/queries';
import { useBranch } from '../../lib/session/branch';
import { useCan } from '../../lib/session/grants';
import { useMe } from '../../lib/session/use-me';
import { BarberSection } from './BarberSection';
import { CustomerSection } from './CustomerSection';
import { PlaceSection } from './PlaceSection';

// The New booking drawer (AD-BKG-01 · AD-FORM-07 / 08 · AD-NAV-06 · add-staff-booking spec "The booking drawer
// creates a staff booking in the order of AD-BKG-01" · design D12): one scrollable `Drawer` — a full-screen
// sheet below 768 px — at `?drawer=booking:new`, with react-hook-form and the shared schema. The sections are in
// the order of AD-BKG-01: phone, name, branch and Shop / Home, barber (then services, date and time, summary).
// The branch is the page's context; with "All branches" chosen it is the user's default branch (AD-NAV-04).

export interface BookingDrawerProps {
  readonly prefill?: BookingPrefill;
  readonly onClose: () => void;
}

export function BookingDrawer({ prefill = {}, onClose }: BookingDrawerProps) {
  const t = useTranslations('booking.drawer');
  const locale = useLocale() as Locale;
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

  // 7.2 — the customer of the typed phone; the name follows the customer until the staff edits it.
  const [e164, setE164] = useState<E164 | null>(null);
  const lookup = usePhoneLookup(e164);
  const nameEdited = useRef(false);
  const { setValue } = form;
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
    selfOnly || self === undefined
      ? self === undefined
        ? undefined
        : [{ id: self.id, name: localized(self, 'name', locale) }]
      : barbers.data?.map((item) => ({ id: item.id, name: item.display_name }));
  const [cleared, setCleared] = useState(false);
  useEffect(() => {
    if (selfOnly || barberOptions === undefined || values.employee_id === '') return;
    if (!barberOptions.some((option) => option.id === values.employee_id)) {
      setValue('employee_id', '', { shouldDirty: true });
      setCleared(true);
    }
  }, [selfOnly, barberOptions, values.employee_id, setValue]);

  const quote = useBookingQuote(
    home
      ? quoteRequestOf({
          branchId,
          home,
          date: values.date,
          employeeId: values.employee_id,
          items: values.items,
        })
      : null,
  );
  const fee = quote.data === undefined ? null : moneyFromWire(quote.data.transport_fee_amount);

  return (
    <Drawer
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('title')}
      urlKey={BOOKING_NEW_KEY}
      dirty={form.formState.isDirty}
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
      </form>
    </Drawer>
  );
}
