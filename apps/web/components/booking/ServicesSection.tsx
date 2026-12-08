'use client';

import {
  type QuoteItemDto,
  type ServiceCategoryDto,
  type ServiceListItemDto,
  ServicePricingMode,
  formatDuration,
  formatMoney,
  localized,
  moneyFromWire,
} from '@point/shared';
import { Button, DataText, type FieldError, FormField, useFormat } from '@point/ui';
import { Plus, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { BookingFormItem } from '../../lib/booking/form-values';
import { OptionsSheet } from './OptionsSheet';
import { ServicePickerSheet } from './ServicePickerSheet';

// The services section (AD-BKG-01 5 · D-SVC-05 · D-SVC-06 · D-SVC-07 · P2.PRC.06 · add-staff-booking task
// 7.4): the items in order — they run back to back for one barber — each with the price, duration and buffer
// of the quote for the barber, the date and the place; "＋ Add service" opens the picker, and an OPTIONS
// service goes on to the option picker. A service the quote says is not sold here shows why.

export interface ServicesSectionProps {
  readonly items: readonly BookingFormItem[];
  readonly onChange: (items: BookingFormItem[]) => void;
  readonly services: readonly ServiceListItemDto[] | undefined;
  readonly categories: readonly ServiceCategoryDto[] | undefined;
  /** The quote's items, in the order of `items`; undefined while there is none. */
  readonly quote: readonly QuoteItemDto[] | undefined;
  readonly branchId: string | undefined;
  readonly home: boolean;
  readonly date: string;
  readonly error?: FieldError | undefined;
}

export function ServicesSection({
  items,
  onChange,
  services,
  categories,
  quote,
  branchId,
  home,
  date,
  error,
}: ServicesSectionProps) {
  const t = useTranslations('booking.drawer.services');
  const tError = useTranslations('error');
  const locale = useLocale() as 'my' | 'en';
  const format = useFormat('ServicesSection');
  const [picking, setPicking] = useState(false);
  const [options, setOptions] = useState<ServiceListItemDto | null>(null);
  // The label of a chosen combination, kept by the variant it names.
  const [labels, setLabels] = useState<Readonly<Record<string, string>>>({});
  const byId = new Map((services ?? []).map((service) => [service.id, service]));

  const add = (item: BookingFormItem) => onChange([...items, item]);
  return (
    <section className="grid gap-3" data-testid="booking-section-services">
      <FormField label={t('label')} required error={error}>
        {() => (
          <ol className="grid gap-2" data-testid="booking-items">
            {items.map((item, index) => {
              const service = byId.get(item.service_id);
              const priced = quote?.[index];
              const name = service === undefined ? '' : localized(service, 'name', locale);
              const label = labels[item.service_variant_id];
              return (
                <li
                  key={`${item.service_id}-${item.service_variant_id}-${index}`}
                  className="flex items-start justify-between gap-2 rounded-md border border-border p-2"
                  data-testid={`booking-item-${index}`}
                >
                  <span className="grid gap-1">
                    <span className="font-semibold">
                      <DataText>{label === undefined ? name : `${name} · ${label}`}</DataText>
                    </span>
                    {priced?.sold === true && priced.unit_price_amount !== null && (
                      <span
                        className="text-sm text-muted-foreground"
                        data-testid="booking-item-detail"
                      >
                        {t('detail', {
                          price: formatMoney(moneyFromWire(priced.unit_price_amount), format),
                          duration: formatDuration(priced.duration_minutes ?? 0, { locale }),
                          buffer: priced.buffer_minutes ?? 0,
                        })}
                      </span>
                    )}
                    {priced?.sold === false && priced.reason !== null && (
                      <span className="text-sm text-destructive" role="alert">
                        {tError(priced.reason)}
                      </span>
                    )}
                  </span>
                  <Button
                    variant="ghost"
                    iconOnly
                    icon={<X />}
                    aria-label={t('remove', { name })}
                    onClick={() => onChange(items.filter((_, at) => at !== index))}
                  />
                </li>
              );
            })}
          </ol>
        )}
      </FormField>
      <Button icon={<Plus />} onClick={() => setPicking(true)} data-testid="booking-add-service">
        {t('add')}
      </Button>
      <ServicePickerSheet
        open={picking}
        onOpenChange={setPicking}
        branchId={branchId}
        services={services}
        categories={categories}
        onPick={(service) => {
          setPicking(false);
          if (service.pricing_mode === ServicePricingMode.OPTIONS) setOptions(service);
          else add({ service_id: service.id, service_variant_id: '' });
        }}
      />
      <OptionsSheet
        service={options}
        branchId={branchId}
        home={home}
        date={date}
        onClose={() => setOptions(null)}
        onAdd={(service, variant) => {
          setLabels((current) => ({ ...current, [variant.variantId]: variant.label }));
          add({ service_id: service.id, service_variant_id: variant.variantId });
          setOptions(null);
        }}
      />
    </section>
  );
}
