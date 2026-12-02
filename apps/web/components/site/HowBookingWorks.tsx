'use client';

import { CalendarClock, Scissors, UserRound } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { SectionHeading } from './SectionHeading';

// "How booking works" (FE-HOME-04 · D-CUS-04 · D-CUS-05): three short steps with icons, then the line that says
// there is no account and no SMS. The icons are in the decoration colour — large icons on `--card` (FE-VIS-01b).
const STEPS = [
  { key: 'choose', Icon: Scissors },
  { key: 'time', Icon: CalendarClock },
  { key: 'details', Icon: UserRound },
] as const;

export function HowBookingWorks() {
  const t = useTranslations('site.home.how');
  return (
    <section aria-labelledby="how-title" data-slot="how-booking-works">
      <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-4 px-4 py-8">
        <SectionHeading id="how-title">{t('title')}</SectionHeading>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map(({ key, Icon }) => (
            <li
              key={key}
              className="flex items-center gap-4 rounded-lg border border-border bg-card p-4 text-lg"
            >
              <Icon
                aria-hidden
                className="size-8 shrink-0"
                style={{ color: 'var(--decoration)' }}
              />
              <span>{t(key)}</span>
            </li>
          ))}
        </ol>
        <p className="text-base text-muted-foreground">{t('note')}</p>
      </div>
    </section>
  );
}
