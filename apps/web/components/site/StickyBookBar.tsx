'use client';

import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';

import { BookCta } from './BookCta';

// The bar that keeps *Book at this branch* in reach on a phone (FE-BR-01): fixed to the bottom edge below 768 px,
// on the page background with a border above it, clear of the home indicator. The page adds the room under its last
// section so the footer is never covered.
export function StickyBookBar({ locale, branch }: Readonly<{ locale: Locale; branch: string }>) {
  const t = useTranslations('site.branch');
  return (
    <div
      data-slot="sticky-book-bar"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden"
    >
      <BookCta locale={locale} branch={branch} fullWidth>
        {t('book_here')}
      </BookCta>
    </div>
  );
}
