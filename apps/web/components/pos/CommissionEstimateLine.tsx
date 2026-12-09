'use client';

import { useTranslations } from 'next-intl';

import type { SaleDto } from '@point/shared';

import { useKyat } from '../../lib/earnings/money';
import { useCan } from '../../lib/session/grants';

// The commission estimate line of the checkout (AD-POS-07 item 5 · D-COM-04 · AD-HELP-02 · AD-PERM-05 · add-commission-estimate
// design D8): after the total and before the payment, only when the API gave the performer an estimate (`commission_estimate`
// is null for everyone else and for a performer with no plan, CE1 = A) and `can('earnings.view_own')`; otherwise nothing is
// rendered — not empty, not disabled. "How is this calculated?" shows this sale, the month so far and the estimate (CE4: no
// tiers). The line changes nothing in the total, the payment or the Finish button.
export function CommissionEstimateLine({ sale }: Readonly<{ sale: SaleDto }>) {
  const t = useTranslations('pos.checkout');
  const kyat = useKyat();
  const can = useCan()('earnings.view_own');
  const estimate = sale.commission_estimate;
  if (!can || estimate === null) return null;
  return (
    <section className="grid gap-1" data-testid="commission-estimate">
      <p data-testid="commission-estimate-line">
        {t('commission_estimate.line', { amount: kyat(estimate.estimate_amount) })}
      </p>
      <details className="text-sm" data-testid="commission-estimate-help">
        <summary className="min-h-11 cursor-pointer py-3">{t('howCalculated')}</summary>
        <dl className="mt-2 grid gap-1">
          <div className="flex justify-between gap-3">
            <dt>{t('commission_estimate.help.this_sale')}</dt>
            <dd data-testid="commission-estimate-base">{kyat(estimate.base_amount)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>{t('commission_estimate.help.month_so_far')}</dt>
            <dd data-testid="commission-estimate-month">
              {kyat(estimate.month_to_date_base_amount)}
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-border pt-1 font-semibold">
            <dt>{t('commission_estimate.help.estimate')}</dt>
            <dd data-testid="commission-estimate-amount">{kyat(estimate.estimate_amount)}</dd>
          </div>
        </dl>
      </details>
    </section>
  );
}
