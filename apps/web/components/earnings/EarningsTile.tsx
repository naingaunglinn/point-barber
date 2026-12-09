'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { Skeleton } from '@point/ui';

import { useMyEarnings } from '../../lib/earnings/queries';
import { useKyat } from '../../lib/earnings/money';
import { screenProblem } from '../../lib/pos/problem';
import { EarningsError } from './EarningsError';

// The Today earnings tile (AD-TODAY-01 item 6 · AD-DSH-01 · AD-PERM-05 · AD-STATE-01 / 03 · add-commission-estimate
// design D8): today's sales and the month's commission estimate with "final at month end" — or "No plan = no commission"
// for a barber with no plan (CE5). Absent while the flag is OFF (no request is made, AD-PERM-05) and while `/me` says
// so; a skeleton after 400 ms; a failed load shows the error with Retry and leaves the other items alone. It links to
// My earnings. `aria-live="polite"` announces the refresh after a sale.
export function EarningsTile() {
  const t = useTranslations('earnings');
  const kyat = useKyat();
  const query = useMyEarnings();
  if (query.fetchStatus === 'idle' && query.data === undefined && !query.isError) return null;
  if (query.isError) {
    return (
      <EarningsError problem={screenProblem(query.error)} onRetry={() => void query.refetch()} />
    );
  }
  if (query.data === undefined) return <Skeleton shape="tile" />;
  if (query.data === null) return null;
  const earnings = query.data;
  return (
    <Link
      href="/me/earnings"
      className="grid gap-1 rounded-lg border border-border p-4"
      aria-live="polite"
      data-testid="earnings-tile"
    >
      <span className="text-sm text-muted-foreground">{t('title')}</span>
      <span className="flex items-baseline justify-between gap-3">
        <span>{t('today_sales')}</span>
        <span className="font-numeric font-semibold" data-testid="earnings-tile-today">
          {kyat(earnings.today_sales_amount)}
        </span>
      </span>
      {earnings.commission_estimate_amount === null ? (
        <span data-testid="earnings-tile-no-plan">{t('no_plan')}</span>
      ) : (
        <span className="flex items-baseline justify-between gap-3">
          <span>
            {t('estimate')} · {t('final_at_month_end')}
          </span>
          <span className="font-numeric font-semibold" data-testid="earnings-tile-estimate">
            {kyat(earnings.commission_estimate_amount)}
          </span>
        </span>
      )}
    </Link>
  );
}
