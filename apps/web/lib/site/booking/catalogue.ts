import type { Locale } from '@point/i18n';
import { localized, type PublicBookingOptionsDto } from '@point/shared';

import type { BookingSelection } from './url-state';

// What the services step reads of the options answer (FE-BK-04 · FE-BK-05 · FE-BK-06 · design D4): the price and
// duration of a service or of its chosen option cell, the services a home barber does, the selection with a service
// added or removed. Pure — the components only draw it.
export type OptionsService = PublicBookingOptionsDto['services'][number];
export type OptionsBarber = PublicBookingOptionsDto['barbers'][number];

export interface ServiceFigures {
  readonly priceAmount: number;
  readonly durationMinutes: number;
  /** The option labels, e.g. "Brown · Short"; absent for a simple service. */
  readonly detail?: string;
}

/** The cell chosen for a service, `null` for a service without options or before one is chosen. */
export const cellOf = (service: OptionsService, cellId: string | null) =>
  cellId === null ? undefined : service.variants.find((cell) => cell.id === cellId);

/** Price and duration of a service in the selection; `null` while an option service has no cell chosen. */
export function figuresOf(
  service: OptionsService,
  cellId: string | null,
  locale: Locale,
): ServiceFigures | null {
  if (service.pricing_mode === 1) {
    if (service.price_amount === null || service.duration_minutes === null) return null;
    return { priceAmount: service.price_amount, durationMinutes: service.duration_minutes };
  }
  const cell = cellOf(service, cellId);
  if (cell === undefined) return null;
  return {
    priceAmount: cell.price_amount,
    durationMinutes: cell.duration_minutes,
    detail: localized(cell, 'label', locale),
  };
}

/** The barbers who do `service` at the customer's home (FE-BK-04: only those services are offered at home). */
export const homeBarbersOf = (options: PublicBookingOptionsDto, serviceId: string) =>
  options.barbers.filter((barber) => barber.home_service_ids.includes(serviceId));

/** The services the list shows: all of them at the shop, those a home barber does at the customer's home. */
export function visibleServices(
  options: PublicBookingOptionsDto,
  location: BookingSelection['location'],
): OptionsService[] {
  return location === 'home'
    ? options.services.filter((service) => homeBarbersOf(options, service.id).length > 0)
    : options.services;
}

/** `selection` with `serviceId` (and its option cell) added at the end — services run back-to-back in the order added. */
export const withService = (
  selection: BookingSelection,
  serviceId: string,
  cellId: string | null,
): BookingSelection =>
  selection.services.includes(serviceId)
    ? selection
    : {
        ...selection,
        services: [...selection.services, serviceId],
        options: [...selection.options, cellId],
      };

export const withoutService = (
  selection: BookingSelection,
  serviceId: string,
): BookingSelection => {
  const keep = selection.services.flatMap((id, index) => (id === serviceId ? [] : [index]));
  return {
    ...selection,
    services: keep.map((index) => selection.services[index] ?? ''),
    options: keep.map((index) => selection.options[index] ?? null),
  };
};
