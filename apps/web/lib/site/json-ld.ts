import type { Locale } from '@point/i18n';
import { localized, normalizePhone, type PublicBranch, type PublicSite } from '@point/shared';

import { textIn } from './text-in';

// The schema.org data of the public pages (FE-SEO-03 · FE-BR-06 · design D10): a `HairSalon` for each branch page and
// an `Organization` for the home page, built by pure functions and written into the page by `safeJsonForScript()`.
// The stored texts (company name, addresses, notices) are user input, so the serialiser leaves no character that
// could close the `<script>` element (R9).

const SCHEMA = 'https://schema.org';
const DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

/** `JSON.stringify`, then `<`, `>`, `&`, U+2028 and U+2029 written as `\uXXXX`: still the same JSON, never markup. */
export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll(' ', '\\u2028')
    .replaceAll(' ', '\\u2029');
}

const HTTP_LINK = /^https?:\/\//i;

/** The company's `http(s)` social links, in the order the admin entered them (a Viber number is not a link). */
export function sameAsOf(socialLinks: Readonly<Record<string, unknown>>): string[] {
  return Object.values(socialLinks).flatMap((value) =>
    typeof value === 'string' && HTTP_LINK.test(value.trim()) ? [value.trim()] : [],
  );
}

/** A path of the API's media route (`/api/v1/public/media/…`) as an address on the site's own origin. */
const absolute = (origin: string, path: string | null): string | undefined =>
  path === null ? undefined : HTTP_LINK.test(path) ? path : `${origin}${path}`;

/** The `HairSalon` block of a branch page. `geo` only when both coordinates are set. */
export function hairSalonLd(branch: PublicBranch, site: PublicSite, locale: Locale) {
  const phone = branch.phone === null ? 'phone_invalid' : normalizePhone(branch.phone);
  const origin = site.site_origin;
  const opening = branch.hours.flatMap((row) => {
    const day = DAYS[row.day_of_week - 1];
    return row.is_closed || row.opens_at === null || row.closes_at === null || day === undefined
      ? []
      : [
          {
            '@type': 'OpeningHoursSpecification',
            dayOfWeek: day,
            opens: row.opens_at,
            closes: row.closes_at,
          },
        ];
  });
  return {
    '@context': SCHEMA,
    '@type': 'HairSalon',
    name: `${localized(site.company, 'name', locale)} — ${localized(branch, 'name', locale)}`,
    url: `${origin}/${locale}/branches/${branch.code}`,
    image: absolute(origin, site.content.share_image_url ?? site.content.cover_image_url),
    telephone: phone === 'phone_invalid' ? undefined : phone,
    address: {
      '@type': 'PostalAddress',
      streetAddress: textIn(locale, branch.address_mm, branch.address_en) ?? undefined,
      addressCountry: 'MM',
    },
    geo:
      branch.latitude === null || branch.longitude === null
        ? undefined
        : { '@type': 'GeoCoordinates', latitude: branch.latitude, longitude: branch.longitude },
    openingHoursSpecification: opening,
    sameAs: sameAsOf(site.company.social_links),
  };
}

/** The `Organization` block of the home page: the logo, the branches and the same `sameAs`. */
export function organizationLd(site: PublicSite, locale: Locale) {
  const origin = site.site_origin;
  return {
    '@context': SCHEMA,
    '@type': 'Organization',
    name: localized(site.company, 'name', locale),
    url: `${origin}/${locale}`,
    logo: absolute(origin, site.company.logo_url),
    subOrganization: site.branches.map((branch) => {
      const phone = branch.phone === null ? 'phone_invalid' : normalizePhone(branch.phone);
      return {
        '@type': 'HairSalon',
        name: localized(branch, 'name', locale),
        url: `${origin}/${locale}/branches/${branch.code}`,
        telephone: phone === 'phone_invalid' ? undefined : phone,
      };
    }),
    sameAs: sameAsOf(site.company.social_links),
  };
}
