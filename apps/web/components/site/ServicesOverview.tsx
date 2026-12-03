'use client';

import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  formatDuration,
  localized,
  type PublicOverviewService,
  type PublicServiceGroup,
} from '@point/shared';

import { textIn } from '../../lib/site/text-in';
import { SectionHeading } from './SectionHeading';

/** The services shown per category on the home page, in catalogue order (FE-HOME-03 · owner PS5 ★). */
export const SERVICES_PER_CATEGORY = 3;

function duration(service: PublicOverviewService, locale: Locale): string | null {
  if (service.duration_range !== null) {
    const { min, max } = service.duration_range;
    return `${formatDuration(min, { locale })} – ${formatDuration(max, { locale })}`;
  }
  return service.duration_minutes === null
    ? null
    : formatDuration(service.duration_minutes, { locale });
}

function ServiceDescription({
  locale,
  service,
}: Readonly<{ locale: Locale; service: PublicOverviewService }>) {
  const text = textIn(locale, service.public_description_mm, service.public_description_en);
  return text === null ? null : <span className="text-base text-muted-foreground">{text}</span>;
}

// The services overview (FE-HOME-03 · FE-CMP-03): categories with up to three services each — name, short public
// description, duration — and the note "Prices by branch" linking to the branches. No price, whatever
// `site.show_prices` is: prices differ per branch and live on the branch pages (the API sends none here).
export function ServicesOverview({
  locale,
  groups,
}: Readonly<{ locale: Locale; groups: readonly PublicServiceGroup[] }>) {
  const t = useTranslations('site.home');
  if (groups.length === 0) return null;
  return (
    <section aria-labelledby="services-title" data-slot="services-overview">
      <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-4 px-4 py-8">
        <SectionHeading id="services-title">{t('services_title')}</SectionHeading>
        {groups.map(({ category, items }) => (
          <div key={category.id} className="flex flex-col gap-3">
            <h3 className="text-xl font-semibold">{localized(category, 'name', locale)}</h3>
            <ul className="grid gap-3 md:grid-cols-3">
              {items.slice(0, SERVICES_PER_CATEGORY).map((service) => (
                <li
                  key={service.service_id}
                  className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4"
                >
                  <span className="text-lg font-semibold">
                    {localized(service, 'name', locale)}
                  </span>
                  <ServiceDescription locale={locale} service={service} />
                  <span className="font-numeric text-base">{duration(service, locale)}</span>
                  <a href="#branches" className="text-base underline underline-offset-4">
                    {t('prices_by_branch')}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
