'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import Link from 'next/link';

import type { Locale } from '@point/i18n';
import {
  type BookingDto,
  BookingCancelActor,
  BookingChannel,
  BookingStatus,
  ErrorCode,
  type Instant,
  LocationType,
  bookingDetailsUpdateSchema,
  formatDate,
  formatDateTime,
  formatDuration,
  formatTimeRange,
  localized,
  moneyFromWire,
  type Problem,
} from '@point/shared';
import {
  Button,
  DataText,
  EmployeeChip,
  type FieldError,
  FormAlert,
  FormField,
  MoneyText,
  StatusBadge,
  TextInput,
  useFormat,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useCustomerAccess } from '../../lib/customers/access';
import { bookingKeys } from '../../lib/booking/booking.keys';
import { useChangedElsewhere } from '../../lib/booking/changed-elsewhere';
import { useUpdateBooking } from '../../lib/booking/read.queries';
import { useCan } from '../../lib/session/grants';
import { useMe } from '../../lib/session/use-me';

// The booking detail (AD-BKG-03 · AD-DET-01 / 02 · AD-FORM-04 · add-staff-booking spec "The booking detail screen
// shows the booking and edits its details while BOOKED" · P3.BKG.05 / 06 · task 8.1): the status badge, date,
// start – end, branch, the barber's chip, the channel ("Staff · <creator>" or "Online"), the items as a
// timeline with price, duration and buffer, the Home block, the totals and — for a CANCELLED booking — the
// cancel block. While the booking is BOOKED, its barber and a holder of `booking.update` for its branch can edit
// the name for this booking and, for HOME, the address and note; a `conflict` shows Reload. Actions of later
// changes (Start — #40, Reschedule / Cancel — #38) are absent.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

const ACTOR_KEY = {
  [BookingCancelActor.CUSTOMER]: 'customer',
  [BookingCancelActor.STAFF]: 'staff',
  [BookingCancelActor.SYSTEM]: 'system',
} as const;

export interface BookingDetailProps {
  readonly booking: BookingDto;
  /** Loads the booking again after a `conflict`. */
  readonly onReload: () => Promise<unknown>;
}

export function BookingDetail({ booking, onReload }: BookingDetailProps) {
  const t = useTranslations('booking.detail');
  const locale = useLocale() as Locale;
  const format = useFormat('BookingDetail');
  const me = useMe().data;
  const can = useCan();
  const customers = useCustomerAccess().any;
  const [editing, setEditing] = useState(false);
  // An outside change to this booking (AD-RT-02 · AD-RT-01): the calendar heard the event and announced it; the
  // booking is read again, and a form with input shows the banner instead of taking the new values.
  const changedElsewhere = useChangedElsewhere(booking.id);
  const queryClient = useQueryClient();
  const bookingId = booking.id;
  useEffect(() => {
    if (changedElsewhere > 0) {
      void queryClient.invalidateQueries({ queryKey: bookingKeys.detail(bookingId) });
    }
  }, [changedElsewhere, queryClient, bookingId]);
  const branch = me?.branches_in_scope.find((item) => item.id === booking.branch_id);
  const home = booking.location_type === LocationType.HOME;
  // Only a BOOKED booking changes, for its own barber or a holder of the code at its branch (P3.BKG.06).
  const mayEdit =
    booking.status === BookingStatus.BOOKED &&
    (can('booking.update', { branchId: booking.branch_id }) ||
      me?.employee.id === booking.booked_employee.id);
  const channel =
    booking.channel === BookingChannel.STAFF
      ? t('channel.staff', { name: booking.created_by?.display_name ?? '' })
      : t('channel.online');

  return (
    <div className="grid gap-6" data-testid="booking-detail">
      <section className="grid gap-2" data-testid="booking-header">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge table="bookings" code={booking.status} />
          <span className="font-numeric font-semibold" data-testid="booking-when">
            {formatDate(booking.business_date, format)} ·{' '}
            {formatTimeRange(booking.starts_at, booking.ends_at, format)}
          </span>
        </div>
        {branch === undefined ? null : (
          <p data-testid="booking-detail-branch">
            <DataText>{localized(branch, 'name', locale)}</DataText>
          </p>
        )}
        <EmployeeChip name={booking.booked_employee.display_name} />
        <p className="text-sm text-muted-foreground" data-testid="booking-channel">
          {channel}
        </p>
        <p data-testid="booking-customer-name">
          {customers ? (
            <Link
              href={`/customers/${booking.customer.id}`}
              className="font-semibold text-primary underline"
            >
              <DataText>{booking.customer_name}</DataText>
            </Link>
          ) : (
            <span className="font-semibold">
              <DataText>{booking.customer_name}</DataText>
            </span>
          )}
        </p>
      </section>

      <ol className="grid gap-3 border-s-2 border-border ps-4" data-testid="booking-timeline">
        {booking.items.map((item) => (
          <li key={item.id} className="grid gap-1" data-testid={`booking-line-${item.sort_order}`}>
            <span className="font-semibold">
              <DataText>
                {[localized(item.service, 'name', locale), variantLabel(item, locale)]
                  .filter((part) => part !== null)
                  .join(' · ')}
              </DataText>
            </span>
            <span className="text-sm text-muted-foreground">
              <MoneyText amount={moneyFromWire(item.unit_price_amount)} /> ·{' '}
              {formatDuration(item.duration_minutes, { locale })} ·{' '}
              {t('line.buffer', { minutes: item.buffer_minutes })}
            </span>
          </li>
        ))}
      </ol>

      {home && (
        <section className="grid gap-1" data-testid="booking-home">
          <h3 className="text-sm font-semibold">{t('home.title')}</h3>
          <p>
            <DataText>{booking.home_address ?? ''}</DataText>
          </p>
          {booking.home_address_note !== null && (
            <p className="text-sm text-muted-foreground">
              <DataText>{booking.home_address_note}</DataText>
            </p>
          )}
          {booking.transport_fee_amount !== null && (
            <p className="flex gap-2 text-sm">
              <span>{t('home.fee')}</span>
              <MoneyText amount={moneyFromWire(booking.transport_fee_amount)} />
            </p>
          )}
        </section>
      )}

      <p className="flex gap-2 font-semibold" data-testid="booking-total">
        <span>{t('total')}</span>
        <MoneyText amount={moneyFromWire(booking.total_amount)} />
      </p>

      {booking.cancel !== null && (
        <section className="grid gap-1" data-testid="booking-cancel">
          <h3 className="text-sm font-semibold">{t('cancel.title')}</h3>
          <p>
            <DataText>{localized(booking.cancel.reason, 'name', locale)}</DataText>
          </p>
          {booking.cancel.note !== null && (
            <p className="text-sm text-muted-foreground">
              <DataText>{booking.cancel.note}</DataText>
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {t(`cancel.actor.${ACTOR_KEY[booking.cancel.actor]}`)} ·{' '}
            {formatDateTime(booking.cancel.cancelled_at as Instant, format)}
          </p>
        </section>
      )}

      {mayEdit &&
        (editing ? (
          <DetailsForm
            booking={booking}
            onDone={() => setEditing(false)}
            onReload={async () => {
              await onReload();
            }}
          />
        ) : (
          <div>
            <Button onClick={() => setEditing(true)} data-testid="booking-edit">
              {t('edit')}
            </Button>
          </div>
        ))}
    </div>
  );
}

const variantLabel = (item: BookingDto['items'][number], locale: Locale): string | null =>
  item.variant_label_mm === null
    ? null
    : localized({ l_mm: item.variant_label_mm, l_en: item.variant_label_en }, 'l', locale);

interface DetailsFormProps {
  readonly booking: BookingDto;
  readonly onDone: () => void;
  readonly onReload: () => Promise<void>;
}

/** The inline edit of P3.BKG.06: only what changed is sent, with the `updated_at` the booking was read with. */
function DetailsForm({ booking: latest, onDone, onReload }: DetailsFormProps) {
  const t = useTranslations('booking.detail');
  const tBanner = useTranslations('booking.drawer');
  const tAction = useTranslations('common.action');
  const tReload = useTranslations('settings.company');
  const update = useUpdateBooking(latest.id);
  // `booking` is the one the form was opened on (or last reloaded to); `latest` is what the cache holds now. They
  // differ after an outside change (AD-RT-02): a clean form takes the new booking at once, a form with input keeps
  // it and shows the banner with Reload, and a save still carries the `updated_at` the input was written on.
  const [booking, setBooking] = useState(latest);
  const home = booking.location_type === LocationType.HOME;
  const [name, setName] = useState(booking.customer_name);
  const [address, setAddress] = useState(booking.home_address ?? '');
  const [note, setNote] = useState(booking.home_address_note ?? '');
  const [errors, setErrors] = useState<Readonly<Record<string, FieldError>>>({});
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);

  const dirty =
    name !== booking.customer_name ||
    (home && address !== (booking.home_address ?? '')) ||
    (home && note !== (booking.home_address_note ?? ''));
  const outside = latest.updated_at !== booking.updated_at;
  const adopt = () => {
    setBooking(latest);
    setName(latest.customer_name);
    setAddress(latest.home_address ?? '');
    setNote(latest.home_address_note ?? '');
    setErrors({});
    setConflict(false);
  };
  if (outside && !dirty) adopt();

  const save = async () => {
    setAlert(null);
    setConflict(false);
    const changed: Record<string, unknown> = {};
    if (name !== booking.customer_name) changed.customer_name = name;
    if (home && address !== (booking.home_address ?? '')) changed.home_address = address;
    if (home && note !== (booking.home_address_note ?? '')) {
      changed.home_address_note = note.trim() === '' ? null : note;
    }
    // Nothing changed: no request, so `updated_at` does not move for nothing.
    if (Object.keys(changed).length === 0) return onDone();
    const parsed = bookingDetailsUpdateSchema.safeParse({
      ...changed,
      expected_updated_at: booking.updated_at,
    });
    if (!parsed.success) {
      const found: Record<string, FieldError> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? '');
        found[field] ??= {
          code: issue.code,
          ...(issue.code === 'too_small' ? { params: { minimum: Number(issue.minimum) } } : {}),
          ...(issue.code === 'too_big' ? { params: { maximum: Number(issue.maximum) } } : {}),
        };
      }
      setErrors(found);
      return undefined;
    }
    setErrors({});
    try {
      await update.mutateAsync(parsed.data);
      onDone();
    } catch (error) {
      if (!(error instanceof ApiProblem)) return setAlert(NO_ANSWER);
      if (error.problem.code === ErrorCode.CONFLICT) return setConflict(true);
      return setAlert(error.problem);
    }
    return undefined;
  };

  return (
    <form
      noValidate
      className="grid gap-4"
      data-testid="booking-edit-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {outside && dirty && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3"
          data-testid="booking-updated-elsewhere"
        >
          <span>{tBanner('updatedElsewhere')}</span>
          <Button
            onClick={async () => {
              await onReload();
              adopt();
            }}
            data-testid="booking-updated-reload"
          >
            {tReload('reload')}
          </Button>
        </div>
      )}
      {conflict && (
        <div className="flex flex-wrap items-center gap-3" data-testid="booking-conflict">
          <FormAlert problem={{ code: ErrorCode.CONFLICT, request_id: '' }} />
          <Button
            onClick={async () => {
              setConflict(false);
              await onReload();
              onDone();
            }}
            data-testid="booking-reload"
          >
            {tReload('reload')}
          </Button>
        </div>
      )}
      {alert === null ? null : <FormAlert problem={alert} data-testid="booking-edit-alert" />}
      <FormField label={t('field.name')} required error={errors.customer_name}>
        {(control) => <TextInput {...control} value={name} onChange={setName} maxLength={255} />}
      </FormField>
      {home && (
        <>
          <FormField label={t('field.address')} error={errors.home_address}>
            {(control) => (
              <TextInput {...control} multiline value={address} onChange={setAddress} />
            )}
          </FormField>
          <FormField label={t('field.note')} error={errors.home_address_note}>
            {(control) => <TextInput {...control} multiline value={note} onChange={setNote} />}
          </FormField>
        </>
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          variant="primary"
          loading={update.isPending}
          data-testid="booking-save-details"
        >
          {tAction('save')}
        </Button>
        <Button onClick={onDone}>{tAction('cancel')}</Button>
      </div>
    </form>
  );
}
