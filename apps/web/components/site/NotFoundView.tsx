'use client';

import { useLocale, useTranslations } from 'next-intl';

import { buttonClassName } from '@point/ui';

// The 404 page of the site (FE-SYS-01): a short message in the page language and three links — Home, Branches and
// Book — so the visitor is never at a dead end. The Branches link goes to the branch section of the home page. The
// `<title>` is the heading's text (WCAG 2.4.2 · axe `document-title`): a `not-found` file has no `metadata` of its own,
// so React puts this element into the head.
export function NotFoundView() {
  const t = useTranslations('site');
  const locale = useLocale();
  return (
    <div
      data-testid="site-not-found"
      className="mx-auto flex w-full max-w-[70rem] flex-col gap-4 px-4 py-12"
    >
      <title>{t('system.not_found_title')}</title>
      <h1 className="font-display text-3xl font-bold">{t('system.not_found_title')}</h1>
      <p className="text-base">{t('system.not_found_body')}</p>
      <nav className="flex flex-wrap gap-2">
        <a href={`/${locale}`} className={buttonClassName({ variant: 'secondary' })}>
          {t('system.home')}
        </a>
        <a href={`/${locale}#branches`} className={buttonClassName({ variant: 'secondary' })}>
          {t('layout.nav_branches')}
        </a>
        <a href={`/${locale}/book`} className={buttonClassName({ variant: 'primary' })}>
          {t('home.book_now')}
        </a>
      </nav>
    </div>
  );
}
