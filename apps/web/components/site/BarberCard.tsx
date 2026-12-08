'use client';

import { MapPin } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import { localized, type PublicBarber } from '@point/shared';
import { Button } from '@point/ui';

import { textIn } from '../../lib/site/text-in';
import { BookCta } from './BookCta';
import { RatingRow } from './RatingRow';
import { SiteImage } from './SiteImage';

/** A specialty longer than this is clamped to 3 lines with *More* (FE-HOME-05); shorter ones fit anyway. */
const CLAMP_FROM_CHARACTERS = 90;

function Specialty({ text }: Readonly<{ text: string }>) {
  const common = useTranslations('common.action');
  const [open, setOpen] = useState(false);
  const clamped = !open && text.length > CLAMP_FROM_CHARACTERS;
  return (
    <div className="flex flex-col items-start gap-1">
      <p className={clamped ? 'line-clamp-3 text-base' : 'text-base'}>{text}</p>
      {clamped ? (
        <Button variant="ghost" onClick={() => setOpen(true)} className="min-h-11 px-0">
          {common('more')}
        </Button>
      ) : null}
    </div>
  );
}

/** Where the barber is: the branches of today's shifts in order, else the assignments, in the page language. */
function whereLine(
  t: ReturnType<typeof useTranslations<'site.barber'>>,
  locale: Locale,
  barber: PublicBarber,
): string {
  const names = (list: readonly { name_mm: string; name_en: string | null }[]) =>
    list.map((branch) => localized(branch, 'name', locale)).join(' · ');
  if (barber.today_branches.length > 0)
    return t('today_at', { branches: names(barber.today_branches) });
  if (barber.branches.length > 0) return t('off_today', { branches: names(barber.branches) });
  return t('off_today_plain');
}

// A public barber (FE-HOME-05 · FE-CMP-02a · owner PS2 = B): a square photo — none, and no initials, when there is no
// photo, so the card starts with the name — the name, the branch of today's shift ("Today at …", the branches of
// a split day in shift order) or "Off today · usually at …", the specialty clamped to 3 lines, the shop's rating
// (no rating, no row) and *Book with <name>*, a link to `/<locale>/book?branch=<code>&barber=<id>`; the whole card
// is the link's target. Never a phone or an e-mail: the API sends none. On a branch page (`here` = its code,
// FE-BR-05) the line reads "Today here" or "Not here today" and the link names that branch.
export function BarberCard({
  locale,
  barber,
  here,
}: Readonly<{ locale: Locale; barber: PublicBarber; here?: string }>) {
  const t = useTranslations('site.barber');
  const name = localized(barber, 'name', locale);
  const specialty = textIn(locale, barber.specialty_mm, barber.specialty_en);
  const branch = here ?? barber.today_branches[0]?.code ?? barber.branches[0]?.code;
  const line =
    here === undefined
      ? whereLine(t, locale, barber)
      : (barber.today_here ?? barber.today_branches.some((today) => today.code === here))
        ? t('today_here')
        : t('not_here_today');
  return (
    <article
      data-slot="barber-card"
      className="relative flex flex-col gap-3 overflow-hidden rounded-lg border border-border bg-card p-0 text-card-foreground transition-transform hover:shadow-raised motion-safe:[@media(hover:hover)]:hover:-translate-y-1"
    >
      {barber.photo_url === null ? null : (
        <SiteImage
          src={barber.photo_url}
          alt=""
          width={400}
          height={400}
          sizes="(min-width: 1024px) 18rem, (min-width: 640px) 33vw, 50vw"
          className="aspect-square w-full object-cover"
        />
      )}
      <div className="flex flex-1 flex-col gap-3 p-4">
        <h3 className="text-lg font-semibold">{name}</h3>
        <p className="flex items-start gap-2 text-base">
          <MapPin aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>{line}</span>
        </p>
        {specialty === null ? null : <Specialty text={specialty} />}
        {barber.public_rating === null ? null : <RatingRow rating={barber.public_rating} />}
        <div className="mt-auto">
          <BookCta
            locale={locale}
            branch={branch}
            barber={barber.id}
            fullWidth
            className="static after:inset-0 md:after:inset-0"
          >
            {t('book_with', { name })}
          </BookCta>
        </div>
      </div>
    </article>
  );
}
