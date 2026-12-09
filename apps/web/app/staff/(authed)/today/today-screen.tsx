'use client';

import { useTranslations } from 'next-intl';

import { todayMmt } from '@point/shared';
import { DateText, PageHeader, useGuardedRouter, useNow } from '@point/ui';

import { NextBookingsToday } from '../../../../components/booking/NextBookingsToday';
import { EarningsTile } from '../../../../components/earnings/EarningsTile';
import { ClockChip } from '../../../../components/attendance/ClockChip';
import { StaffOfflineBanner } from '../../../../components/pos/OfflineHelp';
import { TodayList } from '../../../../components/pos/TodayList';
import { InstallTip } from '../../../../components/pwa/InstallTip';
import { TodayTransfers } from '../../../../components/transfers/TodayTransfers';
import { screenProblem } from '../../../../lib/pos/problem';
import { useOpenVisits } from '../../../../lib/pos/queries';
import { TODAY_REALTIME_MAP } from '../../../../lib/realtime/today-map';
import { useRealtime } from '../../../../lib/realtime/use-realtime';

// Today (AD-TODAY-01 / 02 · AD-STATE-01..05 · add-walkin-visit-checkout tasks 10.3 / 10.4): the date as
// `Mon, 05/Oct/2026`, the branch chip in the app bar, ＋ Start as the page's primary action (AD-LAY-05 —
// the way in where the bottom navigation is not shown), and "In progress" — my open visits, oldest
// first. A card's next action opens its sale; ＋ Start opens the arrival step. The page title is the
// screen's name (WCAG 2.4.2 · AD-A11Y-01 — task 13.8). After "In progress" come the transfers to receive
// (add-stock-transfers task 6.6 · AD-TODAY-02): one card for each SENT transfer the caller may receive. The earnings
// tile (add-commission-estimate task 3.4 · AD-TODAY-01 item 6) comes last, only while the own-earnings flag is ON.
export function TodayScreen() {
  const t = useTranslations('today');
  const router = useGuardedRouter();
  const now = useNow();
  const visits = useOpenVisits();
  // The walk-in's events refetch the open visits and the sale named (AD-TODAY-02 · AD-RT-01).
  useRealtime(TODAY_REALTIME_MAP);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="today">
      <title>{t('title')}</title>
      <StaffOfflineBanner />
      <div data-testid="today-header">
        <PageHeader
          title={t('title')}
          subtitle={<DateText value={todayMmt(now)} weekday />}
          primary={{ label: t('nav.start'), onPress: () => router.push('/visits/new') }}
        />
      </div>
      <ClockChip />
      {/* The first-login install tip (add-pwa-install PW10 · AD-LOGIN-05): a card in the content, above the visits list. */}
      <InstallTip />
      <TodayList
        visits={visits.data}
        error={visits.isError ? screenProblem(visits.error) : null}
        onRetry={() => visits.refetch()}
        onOpen={(visit) => router.push(`/sales/${visit.sale.id}`)}
        onStart={() => router.push('/visits/new')}
      />
      <NextBookingsToday />
      <TodayTransfers />
      <EarningsTile />
    </div>
  );
}
