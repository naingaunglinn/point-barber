'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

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
import { useUpdateBooking } from '../../lib/booking/read.queries';
import { useCan } from '../../lib/session/grants';
import { useMe } from '../../lib/session/use-me';
import { CancelBookingDialog } from './CancelBookingDialog';

// The booking detail (AD-BKG-03 · AD-DET-01 / 02 · AD-FORM-04 · add-staff-booking spec "The booking detail screen
// shows the booking and edits its details while BOOKED" · P3.BKG.05 / 06 · task 8.1): the status badge, date,
// start – end, branch, the barber's chip, the channel ("Staff · <creator>" or "Online"), the items as a
// timeline with price, duration and buffer, the Home block, the totals and — for a CANCELLED booking — the
// cancel block. While the booking is BOOKED, its barber and a holder of `booking.update` for its branch can edit
// the name for this booking and, for HOME, the address and note; a `conflict` shows Reload. Its barber and a
// holder of `booking.delete` for its branch can also cancel it, and its barber and a holder of `booking.update`
// reschedule it (the screen of part B2); Start (#40) is absent.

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
  const tCancel = useTranslations('booking.cancel');
  const tReschedule = useTranslations('booking.reschedule');
  const locale = useLocale() as Locale;
  const format = useFormat('BookingDetail');
  const me = useMe().data;
  const can = useCan();
  const router = useRouter();
  const customers = useCustomerAccess().any;
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const branch = me?.branches_in_scope.find((item) => item.id === booking.branch_id);
  const home = booking.location_type === LocationType.HOME;
  const own = me?.employee.id === booking.booked_employee.id;
  // Only a BOOKED booking changes, for its own barber or a holder of the code at its branch (P3.BKG.06).
  const mayEdit =
    booking.status === BookingStatus.BOOKED &&
    (can('booking.update', { branchId: booking.branch_id }) || own);
  const mayReschedule = mayEdit;
  const mayCancel =
    booking.status === BookingStatus.BOOKED &&
    (can('booking.delete', { branchId: booking.branch_id }) || own);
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

      {mayEdit && editing && (
        <DetailsForm
          booking={booking}
          onDone={() => setEditing(false)}
          onReload={async () => {
            await onReload();
          }}
        />
      )}

      {!editing && (mayEdit || mayCancel) && (
        <div className="flex flex-wrap gap-2" data-testid="booking-actions">
          {mayEdit && (
            <Button onClick={() => setEditing(true)} data-testid="booking-edit">
              {t('edit')}
            </Button>
          )}
          {mayReschedule && (
            <Button
              onClick={() => router.push(`/bookings/${booking.id}/reschedule`)}
              data-testid="booking-reschedule-action"
            >
              {tReschedule('confirm')}
            </Button>
          )}
          {mayCancel && (
            <Button
              variant="destructive"
              onClick={() => setCancelling(true)}
              data-testid="booking-cancel-action"
            >
              {tCancel('title')}
            </Button>
          )}
        </div>
      )}

      {cancelling && (
        <CancelBookingDialog booking={booking} own={own} onClose={() => setCancelling(false)} />
      )}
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
function DetailsForm({ booking, onDone, onReload }: DetailsFormProps) {
  const t = useTranslations('booking.detail');
  const tAction = useTranslations('common.action');
  const tReload = useTranslations('settings.company');
  const update = useUpdateBooking(booking.id);
  const home = booking.location_type === LocationType.HOME;
  const [name, setName] = useState(booking.customer_name);
  const [address, setAddress] = useState(booking.home_address ?? '');
  const [note, setNote] = useState(booking.home_address_note ?? '');
  const [errors, setErrors] = useState<Readonly<Record<string, FieldError>>>({});
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);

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
