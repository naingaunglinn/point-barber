import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';

import { isLocale } from '@point/i18n';

import { HomeView } from '../../../components/site/HomeView';
import { JsonLd } from '../../../components/site/JsonLd';
import { homeBarbers } from '../../../lib/site/home-barbers';
import { organizationLd } from '../../../lib/site/json-ld';
import { getSite } from '../../../lib/site/loaders';
import { deriveMetadata, pageMetadata } from '../../../lib/site/page-metadata';

// The home page `/<locale>` (FE-HOME-01 – 06 · FE-IA-01): the sections are `HomeView`. Every text that informs is in
// the server HTML; only "open now" and the closure banner wait for the browser's clock. The data is the cached public
// API, tagged `site`, `home`, `services` and `barbers` (ADR-006). The head comes from `siteMetadata()` (FE-SEO-01).
export async function generateMetadata({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  await connection();
  const site = await getSite();
  return pageMetadata(site, locale, '/', deriveMetadata(site, locale, '/'));
}

export default async function HomePage({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  await connection(); // per request over the cached payload; the build has no API to ask (design D6)
  const site = await getSite();
  return (
    <>
      <JsonLd data={organizationLd(site, locale)} />
      <HomeView locale={locale} site={site} barbers={await homeBarbers(site)} />
    </>
  );
}
