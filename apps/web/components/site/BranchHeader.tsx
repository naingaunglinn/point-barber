'use client';

import { Navigation, Phone } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { localized, normalizePhone, type PublicBranch } from '@point/shared';
import { buttonClassName } from '@point/ui';

import { textIn } from '../../lib/site/text-in';
import { directionsUrl } from './BranchCard';
import { BookCta } from './BookCta';
import { ClosureNotice } from './ClosureNotice';
import { HoursSummary } from './HoursSummary';
import { OpenStatus } from './OpenStatus';

// The head of a branch page (FE-BR-01 · FE-BR-04 · FE-BR-06): the name, the full address, the opening hours as text
// (in the server HTML — owner 07/Dec/2026; no clock, so no live status in it), today's status, the closure notices and
// the three buttons — *Call*, *Directions* (a link out: no map loads with the page) and *Book at this branch*. On a
// phone the Book button lives in the sticky bar (`StickyBookBar`), so the header shows it from 768 px up.
export function BranchHeader({
  locale,
  branch,
}: Readonly<{ locale: Locale; branch: PublicBranch }>) {
  const t = useTranslations('site.branch');
  const name = localized(branch, 'name', locale);
  const address = textIn(locale, branch.address_mm, branch.address_en);
  const phone = branch.phone === null ? 'phone_invalid' : normalizePhone(branch.phone);
  const directions = directionsUrl(branch);
  return (
    <header data-slot="branch-header" className="border-b border-border">
      <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-3 px-4 py-8">
        <h1 className="font-display text-3xl font-bold">{name}</h1>
        {address === null ? null : <p className="text-base">{address}</p>}
        <HoursSummary hours={branch.hours} locale={locale} />
        <OpenStatus hours={branch.hours} closures={branch.closures} />
        {branch.closures.map((closure) => (
          <ClosureNotice
            key={`${closure.start_date}:${closure.end_date}`}
            locale={locale}
            branchName={name}
            closure={closure}
          />
        ))}
        <div className="flex flex-wrap gap-2">
          {phone === 'phone_invalid' ? null : (
            <a href={`tel:${phone}`} className={buttonClassName({ variant: 'secondary' })}>
              <Phone aria-hidden />
              {t('call')}
            </a>
          )}
          {directions === null ? null : (
            <a
              href={directions}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClassName({ variant: 'secondary' })}
            >
              <Navigation aria-hidden />
              {t('directions')}
            </a>
          )}
          <div className="hidden md:block">
            <BookCta locale={locale} branch={branch.code}>
              {t('book_here')}
            </BookCta>
          </div>
        </div>
      </div>
    </header>
  );
}
