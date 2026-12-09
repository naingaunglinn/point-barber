import { type BookingDto, localized } from '@point/shared';

// How the screens name a booking's services (AD-BKG-03 · AD-TODAY-01): the items in order, each in the UI
// language — with its variant label for an OPTIONS service — joined by commas.

export function servicesText(booking: BookingDto, locale: 'my' | 'en'): string {
  return booking.items
    .map((item) => {
      const name = localized(item.service, 'name', locale);
      if (item.variant_label_mm === null) return name;
      const label = localized(
        { label_mm: item.variant_label_mm, label_en: item.variant_label_en },
        'label',
        locale,
      );
      return `${name} · ${label}`;
    })
    .join(', ');
}
