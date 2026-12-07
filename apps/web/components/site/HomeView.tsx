import type { Locale } from '@point/i18n';
import type { PublicBarber, PublicSite } from '@point/shared';

import { BarbersSection } from './BarbersSection';
import { BranchesSection } from './BranchesSection';
import { Hero } from './Hero';
import { HomeClosureBanners } from './HomeClosureBanners';
import { HowBookingWorks } from './HowBookingWorks';
import { Reveal } from './Reveal';
import { ServicesOverview } from './ServicesOverview';

// The home page `/<locale>` (FE-HOME-01 – 06 · FE-IA-01): hero → closure banner → branch cards → how booking works →
// services overview → barbers (only while the owner's switch is on) — the order of FE-HOME-01 on a phone. The
// `/book` route renders this tree too when it names no branch the site can show (design D12).
export function HomeView({
  locale,
  site,
  barbers,
}: Readonly<{ locale: Locale; site: PublicSite; barbers: readonly PublicBarber[] }>) {
  return (
    <div data-testid="site-home">
      <Hero locale={locale} site={site} />
      <HomeClosureBanners locale={locale} branches={site.branches} />
      <Reveal>
        <BranchesSection locale={locale} branches={site.branches} />
      </Reveal>
      <Reveal>
        <HowBookingWorks />
      </Reveal>
      <Reveal>
        <ServicesOverview locale={locale} groups={site.services} />
      </Reveal>
      <Reveal>
        <BarbersSection locale={locale} barbers={barbers} />
      </Reveal>
    </div>
  );
}
