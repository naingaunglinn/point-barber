import { notFound } from 'next/navigation';
import { connection } from 'next/server';

import { isLocale } from '@point/i18n';

import { BarbersSection, HOME_BARBERS } from '../../../components/site/BarbersSection';
import { BranchesSection } from '../../../components/site/BranchesSection';
import { Hero } from '../../../components/site/Hero';
import { HomeClosureBanners } from '../../../components/site/HomeClosureBanners';
import { HowBookingWorks } from '../../../components/site/HowBookingWorks';
import { ServicesOverview } from '../../../components/site/ServicesOverview';
import { getBarbers, getSite } from '../../../lib/site/loaders';

// The home page `/<locale>` (FE-HOME-01 – 06 · FE-IA-01): hero → closure banner → branch cards → how booking works →
// services overview → barbers (only while the owner's switch is on) — the order of FE-HOME-01 on a phone. Every
// text that informs is in the server HTML; only "open now" and the closure banner wait for the browser's clock.
// The data is the cached public API, tagged `site`, `home`, `services` and `barbers` (ADR-006).
export default async function HomePage({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  await connection(); // per request over the cached payload; the build has no API to ask (design D6)
  const site = await getSite();
  const barbers = site.toggles.show_barbers
    ? (await getBarbers({ limit: HOME_BARBERS })).items
    : [];
  return (
    <div data-testid="site-home">
      <Hero locale={locale} site={site} />
      <HomeClosureBanners locale={locale} branches={site.branches} />
      <BranchesSection locale={locale} branches={site.branches} />
      <HowBookingWorks />
      <ServicesOverview locale={locale} groups={site.services} />
      <BarbersSection locale={locale} barbers={barbers} />
    </div>
  );
}
