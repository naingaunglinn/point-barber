import { connection } from 'next/server';
import type { ReactNode } from 'react';

import type { Locale } from '@point/i18n';

import { getSite } from '../../lib/site/loaders';
import { AnnouncementBar } from './AnnouncementBar';
import { SiteContactsProvider } from './SiteContacts';
import { BookingModalHost } from './booking/BookingModalHost';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';

// The frame of every site page (FE-IA-04 · FE-IA-06 · FE-GLB-01 / 02): the announcement bar above the sticky header,
// the page, the footer. It renders per request over the cached payload — the build has no API to ask, and
// `connection()` keeps the server render out of the build — so a save reaches the page within the cache's
// tag revalidation, not the next deploy (ADR-006 · design D6). The page itself is the `children`.
export async function SiteChrome({
  locale,
  children,
}: Readonly<{ locale: Locale; children: ReactNode }>) {
  await connection();
  const site = await getSite();
  const { announcement } = site.content;
  return (
    <>
      {announcement === null ? null : (
        <AnnouncementBar locale={locale} announcement={announcement} />
      )}
      <SiteHeader locale={locale} company={site.company} />
      <main id="content">
        <SiteContactsProvider branches={site.branches}>{children}</SiteContactsProvider>
      </main>
      <SiteFooter locale={locale} site={site} />
      <BookingModalHost locale={locale} branches={site.branches} />
    </>
  );
}
