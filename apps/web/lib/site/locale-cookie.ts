import type { Locale } from '@point/i18n';

// The language cookie of the public site (FE-IA-05 · FE-SEC-05 · proposal reading 12): `NEXT_LOCALE`, path `/`, one
// year, `SameSite=Lax`, written only by the language switch — the only cookie the site sets. The proxy reads it
// to send a bare address to the visitor's language. Kept apart from the staff cookie `point_locale`.
export const SITE_LOCALE_COOKIE = 'NEXT_LOCALE';

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/** The `document.cookie` value that stores `locale`. */
export function siteLocaleCookie(locale: Locale): string {
  return `${SITE_LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${String(ONE_YEAR_SECONDS)}; SameSite=Lax`;
}
