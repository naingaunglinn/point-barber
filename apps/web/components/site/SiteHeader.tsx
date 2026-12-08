'use client';

import { Menu, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import { localized } from '@point/shared';
import { Button } from '@point/ui';

import { BookCta } from './BookCta';
import { SiteImage } from './SiteImage';
import { SiteLanguageSwitch } from './SiteLanguageSwitch';

// The header of every page (FE-IA-04 · FE-GLB-01 · D-WEB-03): the company logo — or, without one, its name as text —
// linking home; *Branches* (the home page's branch section); the language switch; and *Book now* last, the only
// filled primary button. It stays at the top on scroll, 56 px high on a phone, where *Branches* sits in a simple
// menu. Nothing is invented: no logo file means the name.
export interface SiteHeaderProps {
  readonly locale: Locale;
  readonly company: {
    readonly name_mm: string;
    readonly name_en: string | null;
    readonly logo_url: string | null;
  };
}

export function SiteHeader({ locale, company }: Readonly<SiteHeaderProps>) {
  const t = useTranslations('site');
  const [menuOpen, setMenuOpen] = useState(false);
  const name = localized(company, 'name', locale);
  const branches = `/${locale}#branches`;
  return (
    <header
      className="sticky top-0 z-40 border-b border-border bg-background"
      data-slot="site-header"
    >
      <div className="mx-auto flex min-h-14 w-full max-w-[70rem] items-center gap-2 px-4">
        <a
          href={`/${locale}`}
          className="font-display min-w-0 flex-1 truncate text-lg font-bold md:flex-none"
        >
          {company.logo_url === null ? (
            name
          ) : (
            <SiteImage
              src={company.logo_url}
              alt={name}
              width={128}
              height={32}
              sizes="128px"
              className="h-8 w-auto"
              above
            />
          )}
        </a>
        <nav className="hidden flex-1 md:block">
          <a href={branches} className="text-base font-medium underline-offset-4 hover:underline">
            {t('layout.nav_branches')}
          </a>
        </nav>
        <div className="md:hidden">
          <Button
            variant="ghost"
            iconOnly
            icon={menuOpen ? <X aria-hidden /> : <Menu aria-hidden />}
            aria-label={t('layout.menu')}
            aria-expanded={menuOpen}
            aria-controls="site-menu"
            onClick={() => setMenuOpen((open) => !open)}
          />
        </div>
        <SiteLanguageSwitch locale={locale} />
        <BookCta locale={locale}>{t('home.book_now')}</BookCta>
      </div>
      {menuOpen ? (
        <nav id="site-menu" className="border-t border-border px-4 py-2 md:hidden">
          <a href={branches} className="block py-3 text-base font-medium">
            {t('layout.nav_branches')}
          </a>
        </nav>
      ) : null}
    </header>
  );
}
