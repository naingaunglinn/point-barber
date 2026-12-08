'use client';

import { Navigation, Phone } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { localized, normalizePhone, type PublicBranchSummary } from '@point/shared';
import { buttonClassName } from '@point/ui';

import { textIn } from '../../lib/site/text-in';
import { BookCta } from './BookCta';
import { ClosureNotice } from './ClosureNotice';
import { OpenStatus } from './OpenStatus';

// One branch of the home page (FE-HOME-02 · FE-IA-07 · FE-CMP-02): name, address, today's status, its closure
// notices and three large buttons — *Call* (`tel:`), *Directions* (the admin's map link, else a maps address built
// from latitude and longitude) and *Book* (`/<locale>/book?branch=<code>`). The whole card links to the branch
// page through its name; the buttons are separate targets.
const MAPS_SEARCH = 'https://www.google.com/maps/search/?api=1&query=';

/** The Directions address: the admin's `map_url`, else the coordinates, else none. */
export function directionsUrl(branch: PublicBranchSummary): string | null {
  if (branch.map_url !== null && branch.map_url.trim() !== '') return branch.map_url;
  if (branch.latitude === null || branch.longitude === null) return null;
  return `${MAPS_SEARCH}${String(branch.latitude)},${String(branch.longitude)}`;
}

export function BranchCard({
  locale,
  branch,
}: Readonly<{ locale: Locale; branch: PublicBranchSummary }>) {
  const t = useTranslations('site');
  const name = localized(branch, 'name', locale);
  const address = textIn(locale, branch.address_mm, branch.address_en);
  const phone = branch.phone === null ? 'phone_invalid' : normalizePhone(branch.phone);
  const directions = directionsUrl(branch);
  return (
    <article
      data-slot="branch-card"
      data-branch={branch.code}
      className="relative flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground transition-transform hover:shadow-raised motion-safe:[@media(hover:hover)]:hover:-translate-y-1"
    >
      <h3 className="font-display text-xl font-bold">
        <a
          href={`/${locale}/branches/${branch.code}`}
          className="after:absolute after:inset-0 after:content-['']"
        >
          {name}
        </a>
      </h3>
      {address === null ? null : <p className="text-base text-muted-foreground">{address}</p>}
      <OpenStatus hours={branch.hours} closures={branch.closures} />
      {branch.closures.map((closure) => (
        <ClosureNotice
          key={`${closure.start_date}:${closure.end_date}`}
          locale={locale}
          branchName={name}
          closure={closure}
        />
      ))}
      <div className="relative z-10 mt-auto flex flex-wrap gap-2">
        {phone === 'phone_invalid' ? null : (
          <a href={`tel:${phone}`} className={buttonClassName({ variant: 'secondary' })}>
            <Phone aria-hidden />
            {t('branch.call')}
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
            {t('branch.directions')}
          </a>
        )}
        <BookCta locale={locale} branch={branch.code}>
          {t('branch.book')}
        </BookCta>
      </div>
    </article>
  );
}
