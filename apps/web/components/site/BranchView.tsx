import type { Locale } from '@point/i18n';
import type { PublicBranch } from '@point/shared';

import { BarbersSection } from './BarbersSection';
import { BranchHeader } from './BranchHeader';
import { BranchServices } from './BranchServices';
import { OpeningHoursTable } from './OpeningHoursTable';
import { Reveal } from './Reveal';
import { StickyBookBar } from './StickyBookBar';

// The branch page `/<locale>/branches/<code>` (FE-BR-01 – 06): head, hours, services, barbers (only while the owner's
// switch is on — the API sends none otherwise). The `/book` route renders the same tree (design D12), so both
// addresses read from one place. `pb-24` keeps the last section clear of the sticky bar on a phone.
export function BranchView({ locale, branch }: Readonly<{ locale: Locale; branch: PublicBranch }>) {
  return (
    <div data-testid="site-branch" data-branch={branch.code} className="pb-24 md:pb-0">
      <BranchHeader locale={locale} branch={branch} />
      <Reveal>
        <OpeningHoursTable hours={branch.hours} locale={locale} />
      </Reveal>
      <Reveal>
        <BranchServices locale={locale} branch={branch} />
      </Reveal>
      <Reveal>
        <BarbersSection locale={locale} barbers={branch.barbers} here={branch.code} />
      </Reveal>
      <StickyBookBar locale={locale} branch={branch.code} />
    </div>
  );
}
