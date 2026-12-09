import type { PublicBookingOptionsDto } from '@point/shared';

// The P3.PUB.01 answer for B3 on Monday 05/Oct/2026 (add-public-booking-modal tasks 5.1 / 5.3 · spec-fixtures §10): Haircut
// 8,000 / 30 min, Shave 3,000 / 15 min, Hair wash 2,000, Hair colour with the sold cells (Brown · Short 28,000 / 90 min,
// no Brown · Long), Ko Aung and Ko Min. Component tests only.
const id = (n: number) => `0199a3f2-0000-7000-8005-${String(n).padStart(12, '0')}`;
export const SVC = { haircut: id(1), shave: id(2), wash: id(3), colour: id(4) } as const;
export const CAT = id(900);
export const BARBER = { aung: id(801), min: id(802) } as const;
export const COLOUR = { black: id(11), brown: id(12), short: id(21), long: id(22) } as const;
export const CELL = { brownShort: id(31), blackLong: id(32) } as const;

const simple = (n: number, name: string, price: number, minutes: number) => ({
  id: id(n),
  category_id: CAT,
  name_mm: name,
  name_en: name,
  public_description_mm: null,
  public_description_en: null,
  image_url: null,
  pricing_mode: 1 as const,
  price_amount: price,
  duration_minutes: minutes,
  price_varies_by_barber: false,
  option_groups: [],
  variants: [],
});

export function options(patch: Partial<PublicBookingOptionsDto> = {}): PublicBookingOptionsDto {
  return {
    branch: {
      code: 'B3',
      name_mm: 'ပွိုင့် 3.0',
      name_en: 'Point 3.0',
      address_mm: null,
      address_en: 'No. 3, Example Road',
      phone: '09 7700 0003',
      map_url: null,
    },
    location_type: 1,
    home_available: true,
    categories: [{ id: CAT, name_mm: 'ဝန်ဆောင်မှု', name_en: 'Services', sort_order: 1 }],
    services: [
      simple(1, 'Haircut', 8000, 30),
      simple(2, 'Shave', 3000, 15),
      simple(3, 'Hair wash', 2000, 15),
      {
        ...simple(4, 'Hair colour', 0, 0),
        pricing_mode: 2 as const,
        price_amount: null,
        duration_minutes: null,
        option_groups: [
          {
            id: id(41),
            name_mm: 'Colour',
            name_en: 'Colour',
            values: [
              { id: COLOUR.black, name_mm: 'Black', name_en: 'Black' },
              { id: COLOUR.brown, name_mm: 'Brown', name_en: 'Brown' },
            ],
          },
          {
            id: id(42),
            name_mm: 'Length',
            name_en: 'Length',
            values: [
              { id: COLOUR.short, name_mm: 'Short', name_en: 'Short' },
              { id: COLOUR.long, name_mm: 'Long', name_en: 'Long' },
            ],
          },
        ],
        variants: [
          {
            id: CELL.brownShort,
            value_ids: [COLOUR.brown, COLOUR.short],
            label_mm: 'Brown · Short',
            label_en: 'Brown · Short',
            price_amount: 28000,
            duration_minutes: 90,
          },
          {
            id: CELL.blackLong,
            value_ids: [COLOUR.black, COLOUR.long],
            label_mm: 'Black · Long',
            label_en: 'Black · Long',
            price_amount: 40000,
            duration_minutes: 120,
          },
        ],
      },
    ],
    barbers: [
      {
        id: BARBER.aung,
        name_mm: 'Ko Aung',
        name_en: 'Ko Aung',
        photo_url: null,
        public_specialty_mm: null,
        public_specialty_en: null,
        service_ids: [SVC.haircut, SVC.shave, SVC.colour],
        home_service_ids: [SVC.haircut],
      },
      {
        id: BARBER.min,
        name_mm: 'Ko Min',
        name_en: 'Ko Min',
        photo_url: null,
        public_specialty_mm: null,
        public_specialty_en: null,
        service_ids: [SVC.haircut, SVC.shave],
        home_service_ids: [],
      },
    ],
    transport_fee_amount: null,
    rules: {
      slot_interval_minutes: 15,
      advance_window_days: 14,
      customer_change_cutoff_minutes: 120,
      max_services: 5,
    },
    ...patch,
  };
}
