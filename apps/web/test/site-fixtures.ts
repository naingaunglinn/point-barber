import type {
  PublicBarber,
  PublicBranch,
  PublicBranchSummary,
  PublicClosure,
  PublicHoursRow,
  PublicSite,
} from '@point/shared';

// The public site of the scenario rows of add-public-website-pages (design "Scenario rows"): Monday 05/Oct/2026,
// the fixture company, branches B1 / B2 / B3 with 9:00 AM – 9:00 PM every day, B3's closure 12/Oct – 13/Oct, the
// services of category Services and the barbers of spec-fixtures §12. Component and loader tests only.
export const SERVER_TIME = '2026-10-05T10:00:00+06:30';

export const ID = {
  haircut: '0199a3f2-0000-7000-8000-000000000001',
  shave: '0199a3f2-0000-7000-8000-000000000002',
  wash: '0199a3f2-0000-7000-8000-000000000003',
  colour: '0199a3f2-0000-7000-8000-000000000004',
  category: '0199a3f2-0000-7000-8000-0000000000c1',
  koAung: '0199a3f2-0000-7000-8000-0000000000a1',
  koMin: '0199a3f2-0000-7000-8000-0000000000a2',
  kyawZin: '0199a3f2-0000-7000-8000-0000000000a3',
} as const;

export const week = (
  patch: Partial<Record<number, Partial<PublicHoursRow>>> = {},
): PublicHoursRow[] =>
  [1, 2, 3, 4, 5, 6, 7].map((day) => ({
    day_of_week: day,
    is_closed: false,
    opens_at: '09:00',
    closes_at: '21:00',
    ...patch[day],
  }));

export const closure = (patch: Partial<PublicClosure> = {}): PublicClosure => ({
  start_date: '2026-10-12',
  end_date: '2026-10-13',
  notice_mm: 'ပိတ်ရက် (စမ်းသပ်)',
  notice_en: 'Closed (test)',
  ...patch,
});

export const branch = (
  code: string,
  patch: Partial<PublicBranchSummary> = {},
): PublicBranchSummary => ({
  code,
  name_mm: `ပွိုင့် ${code.slice(1)}.0`,
  name_en: `Point ${code.slice(1)}.0`,
  address_mm: null,
  address_en: `No. ${code.slice(1)}, Example Road`,
  phone: `09 7700 000${code.slice(1)}`,
  map_url: null,
  latitude: code === 'B3' ? 16.8409 : null,
  longitude: code === 'B3' ? 96.1735 : null,
  hours: week(),
  closures: code === 'B3' ? [closure()] : [],
  booking_url: `/book?branch=${code}`,
  ...patch,
});

const service = (id: string, name: string, minutes: number | null, range = false) => ({
  service_id: id,
  name_mm: name,
  name_en: name,
  public_description_mm: null,
  public_description_en: `${name} description`,
  image_url: null,
  duration_minutes: range ? null : minutes,
  duration_range: range ? { min: 30, max: 40 } : null,
});

export const site = (patch: Partial<PublicSite> = {}): PublicSite => ({
  company: {
    name_mm: 'ပွိုင့် ဘာဘာရှော့',
    name_en: 'Point Barbershop',
    logo_url: null,
    phone: null,
    email: null,
    address_mm: null,
    address_en: null,
    website_url: null,
    social_links: {
      facebook: 'https://www.facebook.com/point.test',
      tiktok: 'https://www.tiktok.com/@point.test',
      viber: '09 400 000 111',
    },
  },
  content: {
    hero_title: { mm: '', en: null },
    hero_subtitle: { mm: '', en: null },
    cover_image_url: null,
    share_image_url: null,
    share_image_width: null,
    share_image_height: null,
    seo_title: null,
    seo_description: null,
    about_title: { mm: '', en: null },
    about_text: { mm: '', en: null },
    about_image_url: null,
    about_image_width: null,
    about_image_height: null,
    gallery: [],
    announcement: null,
  },
  toggles: { show_prices: false, show_barbers: false },
  branches: [branch('B1'), branch('B2'), branch('B3')],
  services: [
    {
      category: { id: ID.category, name_mm: 'ဝန်ဆောင်မှု', name_en: 'Services' },
      items: [
        service(ID.haircut, 'Haircut', null, true),
        service(ID.shave, 'Shave', 20),
        service(ID.wash, 'Hair wash', 15),
        service(ID.colour, 'Hair colour', 90),
      ],
    },
  ],
  default_language: 'my',
  site_origin: 'https://point.test',
  server_time: SERVER_TIME,
  ...patch,
});

export const barber = (patch: Partial<PublicBarber> = {}): PublicBarber => ({
  id: ID.koAung,
  name_mm: 'ကိုအောင်',
  name_en: 'Ko Aung',
  photo_url: '/media/photo-aung.jpg',
  specialty_mm: null,
  specialty_en: 'Fades and classic cuts',
  public_rating: 4.5,
  today_branches: [
    {
      code: 'B3',
      name_mm: 'ပွိုင့် 3.0',
      name_en: 'Point 3.0',
      starts_at: '2026-10-05T09:00:00+06:30',
      ends_at: '2026-10-05T21:00:00+06:30',
    },
  ],
  branches: [{ code: 'B3', name_mm: 'ပွိုင့် 3.0', name_en: 'Point 3.0' }],
  today_here: null,
  book_url: '/book?branch=B3&barber=0199a3f2-0000-7000-8000-0000000000a1',
  ...patch,
});

const OPTION = {
  colour: '0199a3f2-0000-7000-8000-0000000000d1',
  length: '0199a3f2-0000-7000-8000-0000000000d2',
  black: '0199a3f2-0000-7000-8000-0000000000e1',
  brown: '0199a3f2-0000-7000-8000-0000000000e2',
  blonde: '0199a3f2-0000-7000-8000-0000000000e3',
  short: '0199a3f2-0000-7000-8000-0000000000e4',
  long: '0199a3f2-0000-7000-8000-0000000000e5',
} as const;

/** The Colour × Length grid of Hair colour at B3: five sold cells — Brown · Long is not sold (spec scenario rows). */
const colourGrid = {
  groups: [
    {
      id: OPTION.colour,
      name_mm: 'အရောင်',
      name_en: 'Colour',
      values: [
        { id: OPTION.black, name_mm: 'အနက်', name_en: 'Black' },
        { id: OPTION.brown, name_mm: 'အညို', name_en: 'Brown' },
        { id: OPTION.blonde, name_mm: 'ရွှေဝါ', name_en: 'Blonde' },
      ],
    },
    {
      id: OPTION.length,
      name_mm: 'အရှည်',
      name_en: 'Length',
      values: [
        { id: OPTION.short, name_mm: 'တို', name_en: 'Short' },
        { id: OPTION.long, name_mm: 'ရှည်', name_en: 'Long' },
      ],
    },
  ],
  cells: [
    { value_ids: [OPTION.black, OPTION.short], price_amount: 25000, duration_minutes: 90 },
    { value_ids: [OPTION.black, OPTION.long], price_amount: 35000, duration_minutes: 120 },
    { value_ids: [OPTION.brown, OPTION.short], price_amount: 27000, duration_minutes: 90 },
    { value_ids: [OPTION.blonde, OPTION.short], price_amount: 40000, duration_minutes: 120 },
    { value_ids: [OPTION.blonde, OPTION.long], price_amount: 50000, duration_minutes: 150 },
  ],
};

/** The branch page payload of B3 (P8.PUB.03): prices off by default, `prices: true` is `site.show_prices`. */
export const branchPage = (
  { prices = false, home = false }: { prices?: boolean; home?: boolean } = {},
  patch: Partial<PublicBranch> = {},
): PublicBranch => {
  const item = (id: string, name: string, minutes: number, extra: object = {}) => ({
    service_id: id,
    name_mm: name,
    name_en: name,
    public_description_mm: null,
    public_description_en: `${name} description`,
    image_url: null,
    pricing_mode: 1 as const,
    duration_minutes: minutes,
    duration_range: null,
    ...extra,
  });
  return {
    ...branch('B3'),
    email: null,
    social_links: {},
    services: [
      {
        category: { id: ID.category, name_mm: 'ဝန်ဆောင်မှု', name_en: 'Services' },
        items: [
          item(
            ID.haircut,
            'Haircut',
            30,
            prices
              ? {
                  price_amount: 8000,
                  price_varies_by_barber: true,
                  ...(home ? { home_price_amount: 12000 } : {}),
                }
              : {},
          ),
          item(
            ID.shave,
            'Shave',
            20,
            prices ? { price_amount: 3000, price_varies_by_barber: false } : {},
          ),
          item(
            ID.wash,
            'Hair wash',
            15,
            prices ? { price_amount: 2000, price_varies_by_barber: false } : {},
          ),
        ],
      },
      {
        category: {
          id: '0199a3f2-0000-7000-8000-0000000000c2',
          name_mm: 'ဆိုး',
          name_en: 'Colour',
        },
        items: [
          item(ID.colour, 'Hair colour', 90, {
            pricing_mode: 2 as const,
            ...(prices ? { option_grid: colourGrid } : {}),
          }),
        ],
      },
    ],
    home_service: home
      ? { available: true, ...(prices ? { transport_fee_amount: 6000 } : {}) }
      : { available: false },
    prices_shown: prices,
    barbers: [],
    server_time: SERVER_TIME,
    ...patch,
  };
};
