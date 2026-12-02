'use client';

import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  formatMoney,
  localized,
  moneyFromWire,
  type PublicBranch,
} from '@point/shared';
import { useFormat } from '@point/ui';

import { SectionHeading } from './SectionHeading';
import { ServiceCard } from './ServiceCard';

// The services of a branch (FE-BR-03 · FE-CMP-03 · D-SVC-05): by category in catalogue order, each a `ServiceCard`;
// prices only while the API says `prices_shown`; the home-service note once, with the transport fee only when
// prices are shown. Nothing is rendered for a branch that sells no website service.
export function BranchServices({
  locale,
  branch,
}: Readonly<{ locale: Locale; branch: PublicBranch }>) {
  const t = useTranslations('site.branch');
  const format = useFormat('BranchServices');
  if (branch.services.length === 0) return null;
  const fee = branch.home_service.transport_fee_amount;
  return (
    <section aria-labelledby="services-title" data-slot="branch-services">
      <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-4 px-4 py-8">
        <SectionHeading id="services-title">{t('services_title')}</SectionHeading>
        {branch.home_service.available ? (
          <div data-slot="home-service" className="flex flex-col gap-1 text-base">
            <p>{t('home_service')}</p>
            {branch.prices_shown && fee !== null && fee !== undefined ? (
              <p className="font-numeric">
                {t('transport_fee', { amount: formatMoney(moneyFromWire(fee), format) })}
              </p>
            ) : null}
          </div>
        ) : null}
        {branch.services.map(({ category, items }) => (
          <div key={category.id} className="flex flex-col gap-3">
            <h3 className="text-xl font-semibold">{localized(category, 'name', locale)}</h3>
            <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {items.map((service) => (
                <ServiceCard
                  key={service.service_id}
                  locale={locale}
                  branch={branch.code}
                  service={service}
                  pricesShown={branch.prices_shown}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
