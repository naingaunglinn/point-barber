'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import { BookingChannel, BookingStatus } from '@point/shared';
import { ALL_PRESETS, Button, ChoiceGroup, FilterBar, type FilterValue, Switch } from '@point/ui';

// The filters of the Bookings list (AD-BKG-08 · AD-LIST-01 · AD-L10N-07 · add-booking-list design D7 · spec "The
// Bookings list screen filters by dates, branch, barber, status, channel and Home …"): the shared filter bar — the
// search box, the date presets, the four status chips — then the barber of the context branch ("Any barber"
// first), the channel chips Online · Staff and the *Home* switch. The state lives in the screen, which keeps it in
// the address; the branch is the branch context and has no control here (AD-NAV-04).

const STATUS_CODES = [
  BookingStatus.CANCELLED,
  BookingStatus.BOOKED,
  BookingStatus.STARTED,
  BookingStatus.COMPLETED,
];
const CHANNELS = [BookingChannel.ONLINE, BookingChannel.STAFF] as const;
/** The value of the "Any barber" option: `ChoiceGroup` takes strings. */
const ANY = '';
/** A pressed channel looks like a pressed chip of the filter bar. */
const CHIP =
  'rounded-full aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground';

export interface BarberOption {
  readonly id: string;
  readonly name: string;
}

export interface BookingListFiltersProps {
  readonly value: FilterValue;
  readonly onChange: (value: FilterValue) => void;
  /** The employees of P1.EMP.09 for the context branch; none for "All branches". */
  readonly barbers: readonly BarberOption[];
  readonly employee: string | null;
  readonly onEmployee: (id: string | null) => void;
  readonly channel: readonly BookingChannel[];
  readonly onChannel: (channel: readonly BookingChannel[]) => void;
  readonly home: boolean;
  readonly onHome: (home: boolean) => void;
}

export function BookingListFilters(props: Readonly<BookingListFiltersProps>) {
  const t = useTranslations('booking.list');
  const homeLabel = useId();
  const { channel, onChannel } = props;
  const toggle = (code: BookingChannel) =>
    onChannel(channel.includes(code) ? channel.filter((c) => c !== code) : [...channel, code]);
  return (
    <div className="flex flex-col gap-3" data-testid="booking-list-filters">
      <FilterBar
        value={props.value}
        onChange={props.onChange}
        presets={ALL_PRESETS}
        search={{ placeholder: t('searchPlaceholder') }}
        statuses={{ table: 'bookings', codes: STATUS_CODES }}
      />
      {props.barbers.length === 0 ? null : (
        <div data-testid="booking-list-barber">
          <ChoiceGroup
            label={t('filter.barber')}
            options={[
              { value: ANY, label: t('filter.anyBarber') },
              ...props.barbers.map((barber) => ({ value: barber.id, label: barber.name })),
            ]}
            value={props.employee ?? ANY}
            onChange={(id) => props.onEmployee(id === ANY ? null : id)}
          />
        </div>
      )}
      <div
        role="group"
        aria-label={t('filter.channel')}
        className="flex flex-wrap gap-2"
        data-testid="booking-list-channel"
      >
        {CHANNELS.map((code) => (
          <Button
            key={code}
            aria-pressed={channel.includes(code)}
            className={CHIP}
            onClick={() => toggle(code)}
          >
            {t(`channel.${code}`)}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Switch
          checked={props.home}
          onChange={props.onHome}
          aria-labelledby={homeLabel}
          data-testid="booking-list-home"
        />
        <span id={homeLabel} className="text-sm">
          {t('filter.home')}
        </span>
      </div>
    </div>
  );
}
