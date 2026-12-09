'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';

import { type Locale } from '@point/i18n';
import {
  type BookingCreate,
  type BookingCreatedDto,
  type E164,
  type Instant,
  type Mmk,
  type Problem,
  formatDate,
  formatMoney,
  formatTime,
  formatTimeRange,
  localized,
  moneyFromWire,
  moneyToWire,
  todayMmt,
  businessDateOf,
  quoteSchema,
  type QuoteDto,
} from '@point/shared';
import {
  ALL_BRANCHES,
  Button,
  Drawer,
  type FieldError,
  FormAlert,
  type PhoneValue,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useFormat,
  useNow,
  useTextField,
} from '@point/ui';

import { ApiProblem, api } from '../../lib/api/client';
import { BOOKING_NEW_KEY, type BookingPrefill } from '../../lib/booking/address';
import {
  itemKey,
  useAvailabilityDates,
  useAvailabilitySlots,
} from '../../lib/booking/availability.queries';
import { bookingKeys } from '../../lib/booking/booking.keys';
import {
  type BookingFormValues,
  PLACE,
  bookingFormSchema,
  emptyBookingValues,
  formFieldOf,
} from '../../lib/booking/form-values';
import { newManageToken } from '../../lib/booking/manage-token';
import {
  quoteRequestOf,
  quoteTotal,
  useBookableBarbers,
  useBookingQuote,
  useBookingServices,
  usePhoneLookup,
} from '../../lib/booking/queries';
import { calendarKeys } from '../../lib/calendar/calendar.keys';
import { useCategories } from '../../lib/pos/queries';
import { useBranch } from '../../lib/session/branch';
import { useCan } from '../../lib/session/grants';
import { useMe } from '../../lib/session/use-me';
import { BarberSection } from './BarberSection';
import { CustomerSection } from './CustomerSection';
import { DateTimeSection } from './DateTimeSection';
import { PlaceSection } from './PlaceSection';
import { ServicesSection } from './ServicesSection';
import { SlotTakenAlert } from './SlotTakenAlert';

// The New booking drawer (AD-BKG-01 · AD-FORM-04 / 07 / 08 · AD-NAV-06 · add-staff-booking spec "The booking
// drawer creates a staff booking in the order of AD-BKG-01" · design D12): one scrollable `Drawer` — a
// full-screen sheet below 768 px — at `?drawer=booking:new`, with react-hook-form and the shared schema. The
// sections are in the order of AD-BKG-01: phone, name, branch and Shop / Home, barber, services, date and
// time; the summary — date, start – end, total — and Save are the sticky footer. The branch is the page's
// context; with "All branches" chosen it is the user's default branch (AD-NAV-04).
//
// Save sends one `manage_token`, made at the first Save and kept for every retry of a request that got no
// answer (API-IDEM-03); an answered refusal frees it, so the next Save is a new submit. A refusal keeps every
// choice (AD-FORM-04): `slot_taken` shows the nearest free times, `price_changed` the new total.

export interface BookingDrawerProps {
  readonly prefill?: BookingPrefill;
  readonly onClose: () => void;
  /** The booking was saved (201) or was already saved (200 replay): the screen opens its detail. */
  readonly onSaved: (booking: BookingCreatedDto) => void;
}

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

/** `errors[0].params.next_free` of a 409 `slot_taken` (SB2 · AD-CAL-05). */
function nextFreeOf(problem: Problem): string[] {
  const free = problem.errors?.[0]?.params?.next_free;
  return Array.isArray(free) ? free.filter((item): item is string => typeof item === 'string') : [];
}

/** `context.quote` of a 409 `price_changed`: the quote the server computed now. */
function quoteOf(problem: Problem): QuoteDto | null {
  const parsed = quoteSchema.safeParse(problem.context?.quote);
  return parsed.success ? parsed.data : null;
}

export function BookingDrawer({ prefill = {}, onClose, onSaved }: BookingDrawerProps) {
  const t = useTranslations('booking.drawer');
  const locale = useLocale() as Locale;
  const format = useFormat('BookingDrawer');
  const client = useQueryClient();
  const formId = useId();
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

  const form = useAppForm<BookingFormValues, BookingCreate>(bookingFormSchema(branchId ?? ''), {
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
  const barberSection = useRef<HTMLDivElement>(null);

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
  const [changed, setChanged] = useState<Mmk | null>(null);
  const quoted = quote.data === undefined ? null : quoteTotal(quote.data);
  // After `price_changed` the new total shows until the quote is read again.
  const total = changed ?? quoted;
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

  // 7.6 — Save.
  const token = useRef<string | null>(null);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [nextFree, setNextFree] = useState<string[] | null>(null);
  const save = form.handleSubmit(async (body) => {
    setAlert(null);
    setNextFree(null);
    token.current ??= newManageToken();
    try {
      const created = await api<BookingCreatedDto>('/bookings', {
        method: 'POST',
        body: {
          ...body,
          manage_token: token.current,
          ...(total === null ? {} : { expected_total_amount: moneyToWire(total) }),
        },
      });
      token.current = null;
      void client.invalidateQueries({ queryKey: calendarKeys.all });
      void client.invalidateQueries({ queryKey: bookingKeys.all });
      void client.invalidateQueries({ queryKey: bookingKeys.mine });
      toast.success(t('saved'));
      onSaved(created);
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        // No answer: the token stays, so Save again is a retry of the same booking (AD-NET-01).
        setAlert(NO_ANSWER);
        return;
      }
      token.current = null;
      const { problem } = error;
      if (problem.code === 'slot_taken') {
        setNextFree(nextFreeOf(problem));
        setAlert(null);
      } else if (problem.code === 'price_changed') {
        const fresh = quoteOf(problem);
        if (fresh !== null) setChanged(quoteTotal(fresh));
        void quote.refetch().then(() => setChanged(null));
        setAlert(problem);
      } else {
        const named = {
          ...problem,
          ...(problem.errors === undefined
            ? {}
            : {
                errors: problem.errors.map((item) => ({
                  ...item,
                  field: formFieldOf(item.field),
                })),
              }),
        };
        setAlert(applyProblem(form, named));
      }
    }
  });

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
        <div className="flex w-full flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <p className="font-numeric font-semibold" data-testid="booking-summary">
            {summary}
          </p>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={form.formState.isSubmitting}
            data-testid="booking-save"
          >
            {t('save')}
          </Button>
        </div>
      }
    >
      <form
        id={formId}
        noValidate
        className="grid gap-6"
        data-testid="booking-drawer"
        onSubmit={(event) => void save(event)}
      >
        {alert === null ? null : <FormAlert problem={alert} data-testid="booking-alert" />}
        {nextFree === null ? null : (
          <SlotTakenAlert
            nextFree={nextFree}
            onPick={(startsAt) => {
              setNextFree(null);
              setValue('date', businessDateOf(startsAt), { shouldDirty: true });
              setValue('starts_at', startsAt, { shouldDirty: true });
            }}
            onPickBarber={() =>
              barberSection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
          />
        )}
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
        <div ref={barberSection}>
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
        </div>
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
