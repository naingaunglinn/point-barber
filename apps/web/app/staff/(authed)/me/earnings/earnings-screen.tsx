'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { PageHeader, Skeleton, useNow } from '@point/ui';
import { monthOf, todayMmt } from '@point/shared';

import { EarningsError } from '../../../../../components/earnings/EarningsError';
import { EarningsSummary } from '../../../../../components/earnings/EarningsSummary';
import { MonthStepper } from '../../../../../components/earnings/MonthStepper';
import { useMyEarnings } from '../../../../../lib/earnings/queries';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useCan } from '../../../../../lib/session/grants';

// My earnings (`/me/earnings` · P5.CMS.02 · AD-NAV-07 · AD-DSH-01 · AD-STATE-01 / 03 / 04 · add-commission-estimate CE2): one
// month, starting on the current month, with Previous / Next that never go beyond the current month; the figures of
// `EarningsSummary`. With the flag OFF the page shows the 403 page of AD-STATE-04 — no request is made.
export function EarningsScreen() {
  const t = useTranslations('earnings');
  const tError = useTranslations('error');
  const can = useCan()('earnings.view_own');
  const now = useNow();
  const current = monthOf(todayMmt(now));
  const [month, setMonth] = useState(current);
  const query = useMyEarnings(month);
  if (!can || query.data === null) {
    return (
      <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="earnings-forbidden">
        <title>{t('title')}</title>
        <PageHeader title={t('title')} />
        <p role="alert">{tError('forbidden')}</p>
      </div>
    );
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="earnings">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      <MonthStepper month={month} current={current} onChange={setMonth} />
      {query.isError ? (
        <EarningsError problem={screenProblem(query.error)} onRetry={() => void query.refetch()} />
      ) : query.data === undefined ? (
        <Skeleton shape="card" count={3} />
      ) : (
        <EarningsSummary earnings={query.data} />
      )}
    </div>
  );
}
