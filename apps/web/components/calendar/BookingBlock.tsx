'use client';

import { Globe, House } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { BookingChannel, BookingStatus, LocationType, formatTime } from '@point/shared';
import { Button, DataText, TONE_BORDER_CLASS, toneOfStatus } from '@point/ui';

import type { WholeItem } from '../../lib/calendar/day-model';
import { useHighlighted } from '../../lib/calendar/use-highlight';

// A booking at the viewed branch (AD-CAL-02 · AD-CMP-05 · AD-CMP-06 · D-BKG-22 · D-SCH-03 · D-SVC-07 ·
// AD-A11Y-03): the core from `starts_at` to `ends_at` with its time, the customer's name and the services label of
// the language; the left border takes the tone of the one status map; the house and globe icons carry their flag
// labels as names; the travel and buffer — `block_starts_at` … `starts_at` and `ends_at` … `block_ends_at` — are
// a lighter hatched extension. A button only when `onOpen` is given (`canOpen`).

const minutesBetween = (from: string, to: string): number =>
  (Date.parse(to) - Date.parse(from)) / 60_000;

export function BookingBlock({
  item,
  locale,
  branchName,
  onOpen,
}: Readonly<{
  item: WholeItem;
  locale: Locale;
  /** The Barber view labels the block with its branch (AD-CAL-03 · #86). */
  branchName?: string | undefined;
  onOpen?: (() => void) | undefined;
}>) {
  const t = useTranslations('status');
  const total = minutesBetween(item.block_starts_at, item.block_ends_at);
  const before = (minutesBetween(item.block_starts_at, item.starts_at) / total) * 100;
  const after = (minutesBetween(item.ends_at, item.block_ends_at) / total) * 100;
  const time = `${formatTime(item.starts_at, { locale })} – ${formatTime(item.ends_at, { locale })}`;
  const services = (locale === 'en' ? item.services_label_en : item.services_label_mm) ?? '';
  const status = t(`bookings.${statusName(item.status)}`);
  const name = [time, item.customer_name, services, branchName ?? '', status]
    .filter((part) => part !== '')
    .join(', ');
  // A cancelled booking (the status filter's Cancelled — #86): muted text, the time struck through (AD-CMP-05).
  const cancelled = item.status === BookingStatus.CANCELLED;
  // Another person's change shows `bg-accent` for 2,000 ms (AD-RT-02); a 150 ms fade, none under reduced motion.
  const highlighted = useHighlighted(item.id);
  const tone = TONE_BORDER_CLASS[toneOfStatus('bookings', item.status)];
  const core = (
    <>
      <span
        className={`flex items-center gap-1 text-xs font-semibold ${cancelled ? 'line-through' : ''}`}
      >
        {time}
        {item.location_type === LocationType.HOME ? (
          <span role="img" aria-label={t('flag.home_service')}>
            <House aria-hidden className="size-3.5" />
          </span>
        ) : null}
        {item.channel === BookingChannel.ONLINE ? (
          <span role="img" aria-label={t('flag.online_booking')}>
            <Globe aria-hidden className="size-3.5" />
          </span>
        ) : null}
      </span>
      <span className="text-xs break-words">
        <DataText>{item.customer_name}</DataText>
      </span>
      {branchName === undefined ? null : (
        <span data-testid="block-branch" className="text-xs font-semibold break-words">
          <DataText>{branchName}</DataText>
        </span>
      )}
      {services === '' ? null : (
        <span className="text-xs break-words text-muted-foreground">
          <DataText>{services}</DataText>
        </span>
      )}
    </>
  );
  const coreClass = `flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden rounded-sm border border-border border-l-4 ${highlighted ? 'bg-accent' : 'bg-card'} p-1 text-start transition-colors duration-150 motion-reduce:transition-none ${tone} ${cancelled ? 'text-muted-foreground' : ''}`;
  return (
    <div data-testid="booking-block" data-booking={item.id} className="flex h-full flex-col">
      {before > 0 ? (
        <div
          data-testid="block-before"
          aria-hidden
          className="bg-hatch-light"
          style={{ height: `${before}%` }}
        />
      ) : null}
      {onOpen === undefined ? (
        <div role="group" aria-label={name} className={coreClass}>
          {core}
        </div>
      ) : (
        <Button
          variant="ghost"
          aria-label={name}
          onClick={onOpen}
          className={`${coreClass} h-full min-h-0 w-full items-stretch justify-start font-normal hover:bg-muted`}
        >
          {core}
        </Button>
      )}
      {after > 0 ? (
        <div
          data-testid="block-after"
          aria-hidden
          className="bg-hatch-light"
          style={{ height: `${after}%` }}
        />
      ) : null}
    </div>
  );
}

function statusName(status: WholeItem['status']): 'CANCELLED' | 'BOOKED' | 'STARTED' | 'COMPLETED' {
  switch (status) {
    case BookingStatus.CANCELLED:
      return 'CANCELLED';
    case BookingStatus.BOOKED:
      return 'BOOKED';
    case BookingStatus.STARTED:
      return 'STARTED';
    case BookingStatus.COMPLETED:
      return 'COMPLETED';
  }
}
