'use client';

import {
  type ServiceCategoryDto,
  type ServiceListItemDto,
  ServicePricingMode,
  formatDuration,
  localized,
} from '@point/shared';
import { Button, SearchInput, Sheet } from '@point/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isUnpricedAt } from '../pos/start-chips';

// The service picker of the booking drawer (AD-BKG-01 5 · P2.SVC.01 · D-SVC-05 · add-staff-booking task 7.4):
// a bottom sheet with a search field and the categories in their order; only services sold — and priced — at
// the branch appear, simple and OPTIONS alike (an OPTIONS service goes on to the option picker).

const matches = (service: ServiceListItemDto, text: string) => {
  const needle = text.trim().toLocaleLowerCase();
  return (
    needle === '' ||
    service.name_mm.toLocaleLowerCase().includes(needle) ||
    (service.name_en ?? '').toLocaleLowerCase().includes(needle)
  );
};

export interface ServicePickerSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly branchId: string | undefined;
  /** undefined while it loads. */
  readonly services: readonly ServiceListItemDto[] | undefined;
  readonly categories: readonly ServiceCategoryDto[] | undefined;
  readonly onPick: (service: ServiceListItemDto) => void;
}

export function ServicePickerSheet({
  open,
  onOpenChange,
  branchId,
  services,
  categories,
  onPick,
}: ServicePickerSheetProps) {
  const t = useTranslations('booking.drawer.services');
  const locale = useLocale() as 'my' | 'en';
  const [search, setSearch] = useState('');
  const offered = (services ?? []).filter(
    (service) => !isUnpricedAt(service, branchId) && matches(service, search),
  );
  const groups = (categories ?? [])
    .map((category) => ({
      category,
      rows: offered.filter((service) => service.category_id === category.id),
    }))
    .filter((group) => group.rows.length > 0);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} side="bottom" title={t('pickerTitle')}>
      <div className="grid gap-4" data-testid="booking-service-picker">
        <SearchInput value={search} onChange={setSearch} placeholder={t('search')} />
        {services !== undefined && groups.length === 0 && (
          <p className="text-muted-foreground">{t('empty')}</p>
        )}
        {groups.map(({ category, rows }) => (
          <section
            key={category.id}
            className="grid gap-2"
            aria-label={localized(category, 'name', locale)}
          >
            <h3 className="text-sm font-semibold text-muted-foreground">
              {localized(category, 'name', locale)}
            </h3>
            {rows.map((service) => (
              <Button
                key={service.id}
                fullWidth
                onClick={() => onPick(service)}
                data-testid={`booking-pick-${service.id}`}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span>{localized(service, 'name', locale)}</span>
                  <span className="text-sm text-muted-foreground">
                    {service.pricing_mode === ServicePricingMode.OPTIONS
                      ? t('options')
                      : formatDuration(service.duration_range.min, { locale })}
                  </span>
                </span>
              </Button>
            ))}
          </section>
        ))}
      </div>
    </Sheet>
  );
}
