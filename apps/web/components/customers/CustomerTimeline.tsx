'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import { type TimelineEntryDto, localized, moneyFromWire } from '@point/shared';
import {
  Button,
  DataText,
  DateText,
  EmptyState,
  ErrorState,
  MoneyText,
  Skeleton,
  StatusBadge,
} from '@point/ui';

import { useCustomerTimeline } from '../../lib/customers/queries';
import { screenProblem } from '../../lib/pos/problem';

// The History tab of a customer's page (add-customer-management spec "The timeline lists bookings, visits
// and visit-less sales newest first" · P3.CUS.09 · AD-CMP-11 · AD-CUS-02 · design D10 / D11 · task 4.7): a
// vertical list with a dot per entry — date and time, the type (Booking · Visit · Sale), the status badge,
// the barber, the services (a booking) or the receipt number (a visit or sale), and the amount; a booking
// cancelled for a reason names it ("Customer no-show"). 25 entries at a time; *Load more* loads the next
// page after `next_cursor` and keeps what is shown. A visit not finished has no receipt number or amount,
// so it shows none. The empty state says no booking or sale exists at the viewer's branches.

function Status({ entry }: Readonly<{ entry: TimelineEntryDto }>) {
  if (entry.type === 'booking') return <StatusBadge table="bookings" code={entry.status} />;
  if (entry.type === 'visit') return <StatusBadge table="visits" code={entry.status} />;
  return <StatusBadge table="sales" code={entry.status} />;
}

function Entry({ entry }: Readonly<{ entry: TimelineEntryDto }>) {
  const t = useTranslations('customer');
  const locale = useLocale() as Locale;
  const detail =
    entry.type === 'booking'
      ? localized(
          {
            services_label_mm: entry.services_label_mm ?? '',
            services_label_en: entry.services_label_en,
          },
          'services_label',
          locale,
        )
      : entry.receipt_number;
  const reason =
    entry.type === 'booking' && entry.cancel_reason !== null
      ? localized(entry.cancel_reason, 'name', locale)
      : null;
  return (
    <li
      className="relative grid gap-1 border-l-2 border-border pb-5 pl-5 last:pb-0"
      data-testid="customer-timeline-entry"
      data-entry-type={entry.type}
    >
      <span
        aria-hidden
        className="absolute top-1.5 -left-[7px] size-3 rounded-full border-2 border-background bg-primary"
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{t(`timeline.${entry.type}`)}</span>
        <Status entry={entry} />
        <span className="text-sm text-muted-foreground">
          <DateText value={entry.at} mode="datetime" />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {entry.type === 'sale' ? null : <DataText>{entry.employee.display_name}</DataText>}
        {detail === null || detail === '' ? null : <DataText>{detail}</DataText>}
        {entry.total_amount === null ? null : (
          <MoneyText amount={moneyFromWire(entry.total_amount)} />
        )}
      </div>
      {reason === null ? null : <p className="text-sm text-muted-foreground">{reason}</p>}
    </li>
  );
}

/** One page of the timeline; the last one offers *Load more* while `next_cursor` is set. */
function TimelinePage({
  customerId,
  cursor,
  last,
  onMore,
}: Readonly<{
  customerId: string;
  cursor: string | null;
  last: boolean;
  onMore: (cursor: string) => void;
}>) {
  const t = useTranslations('customer');
  const page = useCustomerTimeline(customerId, cursor);
  if (page.data === undefined && page.isError) {
    const { code, request_id } = screenProblem(page.error);
    return (
      <li>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => page.refetch()}
        />
      </li>
    );
  }
  if (page.data === undefined) {
    return (
      <li aria-busy="true" data-testid="customer-timeline-loading">
        <Skeleton shape="row" count={4} />
      </li>
    );
  }
  const { items, next_cursor } = page.data;
  if (cursor === null && items.length === 0) {
    return (
      <li>
        <EmptyState title={t('timeline.empty')} />
      </li>
    );
  }
  return (
    <>
      {items.map((entry) => (
        <Entry key={`${entry.type}-${entry.id}`} entry={entry} />
      ))}
      {last && next_cursor !== null ? (
        <li className="pt-2">
          <Button onClick={() => onMore(next_cursor)} data-testid="customer-timeline-more">
            {t('timeline.loadMore')}
          </Button>
        </li>
      ) : null}
    </>
  );
}

export function CustomerTimeline({ customerId }: Readonly<{ customerId: string }>) {
  const [cursors, setCursors] = useState<readonly (string | null)[]>([null]);
  return (
    <ol className="grid" data-testid="customer-timeline">
      {cursors.map((cursor, index) => (
        <TimelinePage
          key={cursor ?? 'first'}
          customerId={customerId}
          cursor={cursor}
          last={index === cursors.length - 1}
          onMore={(next) => setCursors((all) => [...all, next])}
        />
      ))}
    </ol>
  );
}
