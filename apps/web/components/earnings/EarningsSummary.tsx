'use client';

import { useTranslations } from 'next-intl';

import type { MyEarnings } from '@point/shared';

import { useKyat } from '../../lib/earnings/money';
import { FinalPanel } from './FinalPanel';
import { TierProgress } from './TierProgress';

// The figures of one month, in the order of CE2: today's sales, the month's sales, the commissionable amount, the estimate
// with "final at month end" (or "No plan = no commission" in its place, CE5), the tiers, and the final figure when there is
// one. Shared by the page (the tile shows a part of it). A `dl` holds only its `dt` / `dd` groups (axe `definition-list`);
// the explanations sit between the lists.
function Row({ label, value, testId }: Readonly<{ label: string; value: string; testId: string }>) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-numeric font-semibold" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

export function EarningsSummary({ earnings }: Readonly<{ earnings: MyEarnings }>) {
  const t = useTranslations('earnings');
  const kyat = useKyat();
  return (
    <div className="grid gap-4" data-testid="earnings-summary">
      <div className="grid gap-2">
        <dl className="grid gap-2">
          <Row
            label={t('today_sales')}
            value={kyat(earnings.today_sales_amount)}
            testId="earnings-today"
          />
          <Row
            label={t('month_sales')}
            value={kyat(earnings.month_sales_amount)}
            testId="earnings-month"
          />
          <Row
            label={t('commissionable')}
            value={kyat(earnings.commissionable_amount)}
            testId="earnings-commissionable"
          />
        </dl>
        <p className="text-sm text-muted-foreground">{t('commissionable_help')}</p>
        {earnings.commission_estimate_amount === null ? (
          <p data-testid="earnings-no-plan">{t('no_plan')}</p>
        ) : (
          <>
            <dl>
              <Row
                label={t('estimate')}
                value={kyat(earnings.commission_estimate_amount)}
                testId="earnings-estimate"
              />
            </dl>
            <p className="text-sm text-muted-foreground">{t('final_at_month_end')}</p>
          </>
        )}
      </div>
      <TierProgress current={earnings.current_tier} next={earnings.next_tier} />
      {earnings.final === null ? null : <FinalPanel final={earnings.final} />}
    </div>
  );
}
