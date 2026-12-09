'use client';

import { useTranslations } from 'next-intl';

import type { MyEarnings } from '@point/shared';

import { useKyat } from '../../lib/earnings/money';

// The current tier and the next one with the amount still to reach it (P5.CMS.02 · AD-DSH-01 · recorded reading 7): in
// words, never by colour alone (AD-A11Y-03). Nothing is shown on the top tier (`next_tier` null) and nothing when the month
// has no single current tier (`current_tier` null).
export function TierProgress({
  current,
  next,
}: Readonly<{ current: MyEarnings['current_tier']; next: MyEarnings['next_tier'] }>) {
  const t = useTranslations('earnings');
  const kyat = useKyat();
  if (current === null) return null;
  return (
    <div className="grid gap-1" data-testid="earnings-tiers">
      <p data-testid="earnings-current-tier">
        {t('current_tier', { rate_percent: current.rate_percent })}
      </p>
      {next === null ? null : (
        <>
          <p data-testid="earnings-next-tier">
            {t('next_tier', {
              rate_percent: next.rate_percent,
              from_amount: kyat(next.from_amount),
            })}
          </p>
          <p className="text-muted-foreground" data-testid="earnings-remaining">
            {t('remaining_to_next', { remaining_amount: kyat(next.remaining_amount) })}
          </p>
        </>
      )}
    </div>
  );
}
