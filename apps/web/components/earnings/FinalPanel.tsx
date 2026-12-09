'use client';

import { useTranslations } from 'next-intl';

import type { MyEarnings } from '@point/shared';

import { useKyat } from '../../lib/earnings/money';

// The final commission of a month whose run is PUBLISHED or PAID (P5.CMS.02 `final` · D-COM-04).
export function FinalPanel({ final }: Readonly<{ final: NonNullable<MyEarnings['final']> }>) {
  const t = useTranslations('earnings');
  const kyat = useKyat();
  return (
    <section className="rounded-lg border border-border p-4" data-testid="earnings-final">
      <h2 className="text-sm text-muted-foreground">{t('final')}</h2>
      <p className="font-numeric text-xl font-semibold">{kyat(final.commission_amount)}</p>
    </section>
  );
}
