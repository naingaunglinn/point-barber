import type { Locale } from '@point/i18n';

/**
 * An optional bilingual text in the page language (D-DB-04 · FE-L10N-02): English shows `en`, falling back to the
 * Myanmar value; Myanmar shows `mm`. An empty or null text is `null`, so a caller omits the line instead of
 * rendering an empty one. (`localized` of @point/shared needs a Myanmar text that is never null.)
 */
export function textIn(locale: Locale, mm: string | null, en: string | null): string | null {
  const filled = (value: string | null) => (value === null || value.trim() === '' ? null : value);
  return locale === 'en' ? (filled(en) ?? filled(mm)) : filled(mm);
}
