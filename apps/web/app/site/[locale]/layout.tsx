import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';

import { isLocale, loadMessages, LOCALES } from '@point/i18n';

import { SiteChrome } from '../../../components/site/SiteChrome';
import { SiteProviders } from '../../../components/site/SiteProviders';
import { RootLayout } from '../../root-layout';

// Root layout of the site tree (the public host — ADR-001 · design D7 · FE-IA-02 · FE-IMPL-01): every page lives
// under `/my/…` or `/en/…`, and this layout sets `<html lang>` from that segment, hands the page its language
// and its `site` texts, and draws the frame. Any other first segment is a 404. The frame reads the cached site
// payload per request inside a Suspense boundary, so the build never needs the API.
export const generateStaticParams = () => LOCALES.map((locale) => ({ locale }));

export default async function SiteLocaleLayout({
  children,
  params,
}: Readonly<{ children: ReactNode; params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const messages = loadMessages(locale);
  return (
    <RootLayout tree="site" locale={locale}>
      <SiteProviders locale={locale} messages={{ site: messages.site, common: messages.common }}>
        <Suspense fallback={null}>
          <SiteChrome locale={locale}>{children}</SiteChrome>
        </Suspense>
        {/* The one slot for add-public-booking-modal's <BookingModalHost /> (#63 — design D12): it opens while `book=1` is
            in the address or the path is /[locale]/book. Nothing here until #63 adds its one line. */}
      </SiteProviders>
    </RootLayout>
  );
}
