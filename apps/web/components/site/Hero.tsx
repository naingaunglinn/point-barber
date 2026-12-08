'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import type { Locale } from '@point/i18n';
import { buttonClassName } from '@point/ui';
import { localized, type PublicSite } from '@point/shared';

import { prefersReducedMotion } from '../../lib/site/motion';
import { BookCta } from './BookCta';
import { SiteImage } from './SiteImage';

// The timeline loads after hydration, never with reduced motion (FE-VIS-07 · design D11).
const HeroTimeline = dynamic(() => import('./HeroTimeline').then((module) => module.HeroTimeline), {
  ssr: false,
});

// The first block of the home page (FE-HOME-01 · FE-VIS-03 · Part 8 §17): the cover image when the owner set one
// — none otherwise, never a stock photo — then the hero title and subtitle in the page language, *Book now*
// (primary) and *Find a branch* (secondary, scrolls to the branches). The text never sits on the photo: the image
// is a short band above it, so the contrast is the page's own (FE-VIS-03) and the first branch card stays in the
// first screen of a 360 × 740 phone (FE-GOAL-01). An empty title shows the company name.
export function Hero({ locale, site }: Readonly<{ locale: Locale; site: PublicSite }>) {
  const t = useTranslations('site.home');
  const root = useRef<HTMLElement>(null);
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    setAnimate(!prefersReducedMotion());
  }, []);
  const { company, content } = site;
  const title =
    localized(
      { title_mm: content.hero_title.mm, title_en: content.hero_title.en },
      'title',
      locale,
    ) || localized(company, 'name', locale);
  const subtitle = localized(
    { subtitle_mm: content.hero_subtitle.mm, subtitle_en: content.hero_subtitle.en },
    'subtitle',
    locale,
  );
  return (
    <section
      ref={root}
      data-slot="hero"
      aria-labelledby="hero-title"
      className="border-b border-border"
    >
      {content.cover_image_url === null ? null : (
        <SiteImage
          src={content.cover_image_url}
          alt=""
          width={1600}
          height={576}
          sizes="100vw"
          className="h-32 w-full object-cover sm:h-56 md:h-72"
          above
        />
      )}
      <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-4 px-4 py-6 md:py-10">
        <h1 id="hero-title" data-hero="title" className="font-display text-3xl font-bold">
          {title}
        </h1>
        {subtitle === '' ? null : (
          <p data-hero="subtitle" className="max-w-prose text-lg text-muted-foreground">
            {subtitle}
          </p>
        )}
        <div data-hero="actions" className="flex flex-wrap gap-3">
          <BookCta locale={locale}>{t('book_now')}</BookCta>
          <a href="#branches" className={buttonClassName({ variant: 'secondary' })}>
            {t('find_branch')}
          </a>
        </div>
      </div>
      {animate ? <HeroTimeline root={root} /> : null}
    </section>
  );
}
