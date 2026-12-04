'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  type ServiceCategoryDto,
  type ServiceDto,
  ServicePricingMode,
  ServiceStatus,
  localized,
} from '@point/shared';
import { ReadOnlyFields } from '@point/ui';

// The Details and Website tabs as text, for a caller without `service.update` at company scope, and for an
// archived service (add-service-catalogue spec "The Services & categories menu and its reach" · AD-PERM-02 ·
// AD-DET-03: inputs are replaced by text, not disabled).

/** The pricing mode as text. */
export function usePricingText(service: Pick<ServiceDto, 'pricing_mode'>): string {
  const t = useTranslations('services.list.mode');
  return service.pricing_mode === ServicePricingMode.OPTIONS ? t('options') : t('simple');
}

const text = (mm: string | null, en: string | null, locale: Locale) =>
  localized({ text_mm: mm ?? '', text_en: en }, 'text', locale);

export function DetailsValues({
  service,
  categories,
}: Readonly<{ service: ServiceDto; categories: readonly ServiceCategoryDto[] }>) {
  const t = useTranslations('services.form');
  const locale = useLocale() as Locale;
  const pricing = usePricingText(service);
  const category = categories.find((item) => item.id === service.category_id);
  return (
    <div data-testid="service-values-details">
      <ReadOnlyFields
        fields={[
          {
            label: t('category'),
            value: category === undefined ? '—' : localized(category, 'name', locale),
          },
          { label: t('name'), value: localized(service, 'name', locale) },
          {
            label: t('description'),
            value: text(service.description_mm, service.description_en, locale) || '—',
          },
          { label: t('pricing'), value: pricing },
          { label: t('buffer'), value: String(service.buffer_minutes) },
          {
            label: t('status'),
            value: service.status === ServiceStatus.ACTIVE ? t('active') : t('inactive'),
          },
        ]}
      />
    </div>
  );
}

export function WebsiteValues({ service }: Readonly<{ service: ServiceDto }>) {
  const t = useTranslations('services.form');
  const locale = useLocale() as Locale;
  return (
    <div data-testid="service-values-website">
      <ReadOnlyFields
        fields={[
          { label: t('showOnWebsite'), value: service.show_on_website ? t('yes') : t('no') },
          {
            label: t('publicDescription'),
            value:
              text(service.public_description_mm, service.public_description_en, locale) || '—',
          },
        ]}
      />
    </div>
  );
}
