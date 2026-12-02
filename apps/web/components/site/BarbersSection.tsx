'use client';

import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import type { PublicBarber } from '@point/shared';

import { BarberCard } from './BarberCard';
import { SectionHeading } from './SectionHeading';

/** The barbers on the home page (FE-HOME-05); the API caps the list and the page asks for this many. */
export const HOME_BARBERS = 12;

// "Our barbers" (FE-HOME-05): a horizontal scroll with snap on a phone — about one card and a bit, so the next one
// shows — and a grid from 768 px. The page renders this only while the owner's *Show barbers* switch is on, and
// nothing at all when the API has no public barber. On a branch page (`here` = its code) the title and the cards
// say "here" (FE-BR-05).
export function BarbersSection({
  locale,
  barbers,
  here,
}: Readonly<{ locale: Locale; barbers: readonly PublicBarber[]; here?: string }>) {
  const t = useTranslations('site');
  if (barbers.length === 0) return null;
  return (
    <section
      id="barbers"
      aria-labelledby="barbers-title"
      data-slot="barbers-section"
      className="scroll-mt-16"
    >
      <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-4 px-4 py-8">
        <SectionHeading id="barbers-title">
          {here === undefined ? t('home.barbers_title') : t('branch.barbers_title')}
        </SectionHeading>
        <ul className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-3 md:overflow-visible lg:grid-cols-4">
          {barbers.slice(0, HOME_BARBERS).map((barber) => (
            <li key={barber.id} className="flex w-[82%] shrink-0 snap-start md:w-auto">
              <div className="flex w-full">
                <BarberCard locale={locale} barber={barber} here={here} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
