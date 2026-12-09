'use client';

import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';

import type { Locale, Messages } from '@point/i18n';
import { FormatProvider } from '@point/ui';

import { MmtClockProvider } from '../../lib/site/use-mmt-now';

// What every site page reads (design D7 · D9): the page language's `site` and `common` texts only — the staff
// namespaces and the booking modal's `book` texts (its own chunk) never travel to a visitor's phone (FE-PERF-01) — the formats of the website profile (`Ks` in both
// languages, FE-FMT-01) and the clock of "open now" (FE-BR-02). Created on the client, so next-intl needs no
// request configuration; the server layout hands the language and its messages down.
export type SiteMessages = Pick<Messages, 'site' | 'common'>;

export function SiteProviders({
  locale,
  messages,
  children,
}: Readonly<{ locale: Locale; messages: SiteMessages; children: ReactNode }>) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Yangon">
      <FormatProvider locale={locale} profile="site">
        <MmtClockProvider>{children}</MmtClockProvider>
      </FormatProvider>
    </NextIntlClientProvider>
  );
}
