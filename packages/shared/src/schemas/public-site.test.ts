import type { z } from 'zod';
import { describe, expect, it } from 'vitest';

import {
  PUBLIC_NEVER_MEMBERS,
  publicBarberSchema,
  publicBarbersQuerySchema,
  publicBranchSchema,
  publicBranchSummarySchema,
  publicServiceSchema,
  publicSiteSchema,
} from './public-site.js';

// add-public-website-pages task 1.2 — each public DTO lists its members one by one and none of them is a
// staff or customer member of the API-PUB-02 never-list.
const keysOf = (schema: z.ZodType): string[] => {
  const shape: unknown = Reflect.get(schema, 'shape');
  return typeof shape === 'object' && shape !== null ? Object.keys(shape) : [];
};

describe('the public DTO member lists (API-PUB-02)', () => {
  it('PublicBarber', () => {
    expect(keysOf(publicBarberSchema)).toStrictEqual([
      'id',
      'name_mm',
      'name_en',
      'photo_url',
      'specialty_mm',
      'specialty_en',
      'public_rating',
      'today_branches',
      'branches',
      'today_here',
      'book_url',
    ]);
  });

  it('PublicBranchSummary', () => {
    expect(keysOf(publicBranchSummarySchema)).toStrictEqual([
      'code',
      'name_mm',
      'name_en',
      'address_mm',
      'address_en',
      'phone',
      'map_url',
      'latitude',
      'longitude',
      'hours',
      'closures',
      'booking_url',
    ]);
  });

  it('PublicBranch adds the page members', () => {
    expect(keysOf(publicBranchSchema).slice(12)).toStrictEqual([
      'email',
      'social_links',
      'services',
      'home_service',
      'prices_shown',
      'barbers',
      'server_time',
    ]);
  });

  it('PublicService', () => {
    expect(keysOf(publicServiceSchema)).toStrictEqual([
      'service_id',
      'name_mm',
      'name_en',
      'public_description_mm',
      'public_description_en',
      'image_url',
      'pricing_mode',
      'duration_minutes',
      'duration_range',
      'price_amount',
      'price_varies_by_barber',
      'home_price_amount',
      'option_grid',
    ]);
  });

  it('PublicSite', () => {
    expect(keysOf(publicSiteSchema)).toStrictEqual([
      'company',
      'content',
      'toggles',
      'branches',
      'services',
      'default_language',
      'site_origin',
      'server_time',
    ]);
  });

  it('no DTO member is on the never-list', () => {
    const never = new Set<string>(PUBLIC_NEVER_MEMBERS);
    for (const schema of [
      publicBarberSchema,
      publicBranchSummarySchema,
      publicBranchSchema,
      publicServiceSchema,
      publicSiteSchema,
    ]) {
      expect(keysOf(schema).filter((key) => never.has(key))).toStrictEqual([]);
    }
  });
});

describe('GET /v1/public/barbers query', () => {
  it('limit defaults to 12, accepts 50 and refuses 51', () => {
    expect(publicBarbersQuerySchema.parse({}).limit).toBe(12);
    expect(publicBarbersQuerySchema.parse({ limit: '50' }).limit).toBe(50);
    expect(publicBarbersQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
  });
});
