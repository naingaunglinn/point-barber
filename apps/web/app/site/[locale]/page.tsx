import { notFound } from 'next/navigation';
import { connection } from 'next/server';

import { isLocale } from '@point/i18n';

import { HomeView } from '../../../components/site/HomeView';
import { homeBarbers } from '../../../lib/site/home-barbers';
import { getSite } from '../../../lib/site/loaders';

// The home page `/<locale>` (FE-HOME-01 – 06 · FE-IA-01): the sections are `HomeView`. Every text that informs is in
// the server HTML; only "open now" and the closure banner wait for the browser's clock. The data is the cached public
// API, tagged `site`, `home`, `services` and `barbers` (ADR-006).
export default async function HomePage({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  await connection(); // per request over the cached payload; the build has no API to ask (design D6)
  const site = await getSite();
  return <HomeView locale={locale} site={site} barbers={await homeBarbers(site)} />;
}
