'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { LOCALES, type Locale } from '@point/i18n';
import { buttonClassName } from '@point/ui';

import { siteLocaleCookie } from '../../lib/site/locale-cookie';

// The language switch of the site (FE-IA-05 · FE-A11Y-02 · FE-SEC-05 · design D9): "မြန်မာ | EN" as text, no
// flags. Each language is a real link to the same page in that language, so it works without JavaScript; the
// click also writes the cookie `NEXT_LOCALE` (one year, `SameSite=Lax`) — the only cookie the site sets. The
// shared `LanguageSwitch` of the staff app cannot serve here: it writes the staff cookie `point_locale` and
// refreshes in place, and the site's language is part of its address.
const LANGUAGE_NAME = { my: 'bilingual.mm', en: 'bilingual.en' } as const;

/** `/my/branches/B3` → `/en/branches/B3`, the query kept; the path is the browser's, with no `/site` prefix. */
export function pageIn(locale: Locale, pathname: string, search: string): string {
  const rest = pathname.replace(/^\/site(?=\/)/, '').replace(/^\/(?:my|en)(?=\/|$)/, '');
  return `/${locale}${rest}${search === '' ? '' : `?${search}`}`;
}

export function SiteLanguageSwitch({ locale }: Readonly<{ locale: Locale }>) {
  const t = useTranslations('site.layout');
  const common = useTranslations('common');
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return (
    <nav aria-label={t('language_label')} data-slot="site-language-switch">
      <ul className="flex items-center">
        {LOCALES.map((option, index) => (
          <li key={option} className={index === 0 ? '' : 'border-l border-border'}>
            <a
              href={pageIn(option, pathname, search)}
              lang={option}
              hrefLang={option}
              aria-label={common(LANGUAGE_NAME[option])}
              aria-current={option === locale ? 'true' : undefined}
              onClick={() => {
                document.cookie = siteLocaleCookie(option);
              }}
              className={buttonClassName(
                { variant: option === locale ? 'primary' : 'ghost' },
                'min-w-11 rounded-none px-3 first:rounded-l-md last:rounded-r-md',
              )}
            >
              {t(`language.${option}`)}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
