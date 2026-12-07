'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  formatDuration,
  formatMoney,
  localized,
  moneyFromWire,
  type PublicService,
} from '@point/shared';
import { Button, useFormat } from '@point/ui';

import { textIn } from '../../lib/site/text-in';
import { BookCta } from './BookCta';
import { PriceGrid } from './PriceGrid';

/** A description longer than this is clamped to 2 lines with *More* (FE-CMP-03). */
const CLAMP_FROM_CHARACTERS = 80;

function Description({ text }: Readonly<{ text: string }>) {
  const common = useTranslations('common.action');
  const [open, setOpen] = useState(false);
  const clamped = !open && text.length > CLAMP_FROM_CHARACTERS;
  return (
    <div className="flex flex-col items-start gap-1">
      <p className={clamped ? 'line-clamp-2 text-base' : 'text-base'}>{text}</p>
      {clamped ? (
        <Button variant="ghost" onClick={() => setOpen(true)} className="min-h-11 px-0">
          {common('more')}
        </Button>
      ) : null}
    </div>
  );
}

function durationText(service: PublicService, locale: Locale): string | null {
  if (service.duration_range !== null) {
    const { min, max } = service.duration_range;
    return `${formatDuration(min, { locale })} – ${formatDuration(max, { locale })}`;
  }
  return service.duration_minutes === null
    ? null
    : formatDuration(service.duration_minutes, { locale });
}

// A service of a branch page (FE-CMP-03 · FE-BR-03): the name in bold, the duration and — only while the owner shows
// prices — the price (`8,000 Ks`) on one line right under it, the description, "Prices vary by barber", the home
// price and the option grid, and a *Book* link to `/<locale>/book?branch=<code>&svc=<id>` (FE-IA-07). With prices
// hidden the card has no amount at all: the API sends none, and this component shows none either.
export function ServiceCard({
  locale,
  branch,
  service,
  pricesShown,
}: Readonly<{ locale: Locale; branch: string; service: PublicService; pricesShown: boolean }>) {
  const t = useTranslations('site.branch');
  const format = useFormat('ServiceCard');
  const name = localized(service, 'name', locale);
  const description = textIn(locale, service.public_description_mm, service.public_description_en);
  const duration = durationText(service, locale);
  const price =
    pricesShown && service.price_amount !== null && service.price_amount !== undefined
      ? formatMoney(moneyFromWire(service.price_amount), format)
      : null;
  const home =
    pricesShown && service.home_price_amount !== null && service.home_price_amount !== undefined
      ? formatMoney(moneyFromWire(service.home_price_amount), format)
      : null;
  const grid = pricesShown ? service.option_grid : null;
  return (
    <li
      data-slot="service-card"
      data-service={service.service_id}
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-card-foreground"
    >
      <h4 className="text-lg font-bold">{name}</h4>
      <p className="font-numeric text-base">
        {[duration, price].filter((part) => part !== null).join(' · ')}
      </p>
      {pricesShown && service.price_varies_by_barber === true ? (
        <p className="text-base text-muted-foreground">{t('prices_vary')}</p>
      ) : null}
      {home === null ? null : (
        <p className="font-numeric text-base">{t('home_price', { amount: home })}</p>
      )}
      {description === null ? null : <Description text={description} />}
      {grid === null || grid === undefined ? null : <PriceGrid locale={locale} grid={grid} />}
      <div className="mt-auto pt-2">
        <BookCta
          locale={locale}
          branch={branch}
          service={service.service_id}
          variant="secondary"
          ariaLabel={t('book_service', { name })}
        >
          {t('book')}
        </BookCta>
      </div>
    </li>
  );
}
