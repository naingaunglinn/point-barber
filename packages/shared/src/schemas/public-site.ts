import { z } from 'zod';

import { timeOfDaySchema } from './schedule.js';
import { wireAmount, wireDate, wireDateTime } from './wire.js';

// The public site API (API Part 8 P8.PUB.01 – 04 · P8-RULE-13 · API-PUB-02 · add-public-website-pages
// design D2 / D3): the shapes of OpenAPI `PublicSite`, `PublicBranchSummary`, `PublicBranch`,
// `PublicService`, `PublicBarber` and the two additions of the ★ answers PS3 / PS4 (`services`,
// `default_language`) and reading 19 (`share_image_width` / `_height`). Every shape is strict and lists
// its members one by one, so a staff phone, e-mail, internal note or user id can never reach a visitor
// (the never-list of API-PUB-02, pinned by public-site.test.ts).

/** The most barbers one request returns (P8.PUB.04). */
export const PUBLIC_BARBERS_MAX = 50;
/** The default number of barbers (FE-HOME-05). */
export const PUBLIC_BARBERS_DEFAULT = 12;
/** Closures that start within this many days are listed (P8-RULE-13). */
export const PUBLIC_CLOSURE_DAYS_AHEAD = 60;

/** The members no public response may carry (API-PUB-02 · FE-SEC-01). */
export const PUBLIC_NEVER_MEMBERS = [
  'user_id',
  'employee_code',
  'internal_notes',
  'note',
  'notes',
  'salary',
  'earnings',
  'staff_phone',
  'staff_email',
  'customer_id',
  'customer_phone',
  'customer_name',
] as const;

const optionalText = z.string().nullable();

const mmEn = z.strictObject({ mm: z.string(), en: z.string().nullable() });

export const publicHoursRowSchema = z.strictObject({
  day_of_week: z.int().min(1).max(7),
  is_closed: z.boolean(),
  opens_at: timeOfDaySchema.nullable(),
  closes_at: timeOfDaySchema.nullable(),
});

export const publicClosureSchema = z.strictObject({
  start_date: wireDate,
  end_date: wireDate,
  notice_mm: z.string(),
  notice_en: optionalText,
});

const branchFields = {
  code: z.string(),
  name_mm: z.string(),
  name_en: optionalText,
  address_mm: optionalText,
  address_en: optionalText,
  phone: optionalText,
  map_url: optionalText,
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  hours: z.array(publicHoursRowSchema),
  closures: z.array(publicClosureSchema),
  booking_url: z.string(),
};

export const publicBranchSummarySchema = z.strictObject(branchFields);

/** The option grid of an OPTIONS service: its groups and only the cells sold here (proposal reading 9). */
export const publicOptionGridSchema = z.strictObject({
  groups: z.array(
    z.strictObject({
      id: z.uuid(),
      name_mm: z.string(),
      name_en: optionalText,
      values: z.array(z.strictObject({ id: z.uuid(), name_mm: z.string(), name_en: optionalText })),
    }),
  ),
  cells: z.array(
    z.strictObject({
      value_ids: z.array(z.uuid()),
      price_amount: wireAmount,
      duration_minutes: z.int().min(0),
    }),
  ),
});

const durationRange = z.strictObject({ min: z.int(), max: z.int() });

/** A service of a branch page (P8.PUB.03); the four price members exist only while prices are shown. */
export const publicServiceSchema = z.strictObject({
  service_id: z.uuid(),
  name_mm: z.string(),
  name_en: optionalText,
  public_description_mm: optionalText,
  public_description_en: optionalText,
  image_url: optionalText,
  pricing_mode: z.union([z.literal(1), z.literal(2)]),
  duration_minutes: z.int().nullable(),
  duration_range: durationRange.nullable(),
  price_amount: wireAmount.nullable().optional(),
  price_varies_by_barber: z.boolean().nullable().optional(),
  home_price_amount: wireAmount.nullable().optional(),
  option_grid: publicOptionGridSchema.nullable().optional(),
});

const category = z.strictObject({ id: z.uuid(), name_mm: z.string(), name_en: optionalText });

/** A service of the home overview (P8.PUB.01 · PS3 ★): never a price. */
export const publicOverviewServiceSchema = z.strictObject({
  service_id: z.uuid(),
  name_mm: z.string(),
  name_en: optionalText,
  public_description_mm: optionalText,
  public_description_en: optionalText,
  image_url: optionalText,
  duration_minutes: z.int().nullable(),
  duration_range: durationRange.nullable(),
});

export const publicServiceGroupSchema = z.strictObject({
  category,
  items: z.array(publicOverviewServiceSchema),
});

const branchRef = z.strictObject({ code: z.string(), name_mm: z.string(), name_en: optionalText });

export const publicBarberSchema = z.strictObject({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: optionalText,
  photo_url: optionalText,
  specialty_mm: optionalText,
  specialty_en: optionalText,
  public_rating: z.number().nullable(),
  today_branches: z.array(
    z.strictObject({
      code: z.string(),
      name_mm: z.string(),
      name_en: optionalText,
      starts_at: wireDateTime,
      ends_at: wireDateTime,
    }),
  ),
  branches: z.array(branchRef),
  today_here: z.boolean().nullable().optional(),
  book_url: z.string(),
});

export const publicBranchSchema = z.strictObject({
  ...branchFields,
  email: optionalText,
  social_links: z.record(z.string(), z.unknown()),
  services: z.array(z.strictObject({ category, items: z.array(publicServiceSchema) })),
  home_service: z.strictObject({
    available: z.boolean(),
    transport_fee_amount: wireAmount.nullable().optional(),
  }),
  prices_shown: z.boolean(),
  barbers: z.array(publicBarberSchema),
  server_time: wireDateTime,
});

export const publicBranchListSchema = z.strictObject({
  items: z.array(publicBranchSummarySchema),
  server_time: wireDateTime,
});

export const publicBarberListSchema = z.strictObject({ items: z.array(publicBarberSchema) });

export const publicSiteSchema = z.strictObject({
  company: z.strictObject({
    name_mm: z.string(),
    name_en: optionalText,
    logo_url: optionalText,
    phone: optionalText,
    email: optionalText,
    address_mm: optionalText,
    address_en: optionalText,
    website_url: optionalText,
    social_links: z.record(z.string(), z.unknown()),
  }),
  content: z.strictObject({
    hero_title: mmEn,
    hero_subtitle: mmEn,
    cover_image_url: optionalText,
    share_image_url: optionalText,
    share_image_width: z.int().nullable(),
    share_image_height: z.int().nullable(),
    seo_title: mmEn.nullable(),
    seo_description: mmEn.nullable(),
    about_title: mmEn,
    about_text: mmEn,
    about_image_url: optionalText,
    about_image_width: z.int().nullable(),
    about_image_height: z.int().nullable(),
    gallery: z
      .array(
        z.strictObject({
          image_url: z.string(),
          width: z.int().nullable(),
          height: z.int().nullable(),
          caption_mm: z.string(),
          caption_en: optionalText,
        }),
      )
      .max(6),
    announcement: z
      .strictObject({
        text_mm: z.string(),
        text_en: optionalText,
        start_date: wireDate,
        end_date: wireDate,
      })
      .nullable(),
  }),
  toggles: z.strictObject({ show_prices: z.boolean(), show_barbers: z.boolean() }),
  branches: z.array(publicBranchSummarySchema),
  services: z.array(publicServiceGroupSchema),
  default_language: z.enum(['my', 'en']),
  site_origin: z.string(),
  server_time: wireDateTime,
});

/** `GET /v1/public/barbers?branch=&limit=` — `limit` 1 … 50, default 12 (else 400 `validation`). */
export const publicBarbersQuerySchema = z.object({
  branch: z.string().trim().min(1).max(50).optional(),
  limit: z.coerce.number().int().min(1).max(PUBLIC_BARBERS_MAX).default(PUBLIC_BARBERS_DEFAULT),
});

export type PublicHoursRow = z.infer<typeof publicHoursRowSchema>;
export type PublicClosure = z.infer<typeof publicClosureSchema>;
export type PublicBranchSummary = z.infer<typeof publicBranchSummarySchema>;
export type PublicOptionGrid = z.infer<typeof publicOptionGridSchema>;
export type PublicService = z.infer<typeof publicServiceSchema>;
export type PublicOverviewService = z.infer<typeof publicOverviewServiceSchema>;
export type PublicServiceGroup = z.infer<typeof publicServiceGroupSchema>;
export type PublicBarber = z.infer<typeof publicBarberSchema>;
export type PublicBranch = z.infer<typeof publicBranchSchema>;
export type PublicSite = z.infer<typeof publicSiteSchema>;
export type PublicBarbersQuery = z.infer<typeof publicBarbersQuerySchema>;
