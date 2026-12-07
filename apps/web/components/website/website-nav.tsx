'use client';

import { useTranslations } from 'next-intl';

import type { Messages } from '@point/i18n';

import { SERVICE_CODES } from '../../lib/services/access';
import { useCan } from '../../lib/session/grants';
import { WEBSITE_CODES } from '../../lib/website/access';
import { seesCompany } from '../settings/company-access';

// The Website menu (AD-NAV-02 · AD-WEB-02 · owner WM1 ★ · add-website-management design D15 · proposal
// reading 1): one list of sections, read by the rail's Website module (after Today and before Settings,
// from 768 px) and by the Website list of the More screen (phone). A section is shown only to a user
// whose grants reach it (hidden, never disabled); with no section shown, Website itself is hidden. Each
// section's label is `website.nav.<key>`. Each part of the change adds its sections: this part has the
// overview and the branches; Site content comes with the part that builds its screen. *Company info* is
// shown with `company.view⁺` and *Services on the website* with `service.view⁺` (the spec's menu rule).

type Can = ReturnType<typeof useCan>;

/** The item keys of `website.nav` — every key but the menu's own title. */
export type WebsiteScreenKey = Exclude<keyof Messages['website']['nav'], 'title'>;

interface WebsiteScreenEntry {
  readonly key: WebsiteScreenKey;
  readonly href: string;
  /** Whether the user's grants show the section (can() — AD-PERM-03). */
  readonly visible: (can: Can) => boolean;
}

const anyWebsiteCode = (can: Can) => WEBSITE_CODES.some((code) => can(code));

/** The sections of Website, in AD-WEB-02 order. */
const anyServiceCode = (can: Can) => SERVICE_CODES.some((code) => can(code));

const SCREENS: readonly WebsiteScreenEntry[] = [
  { key: 'overview', href: '/website', visible: anyWebsiteCode },
  { key: 'branches', href: '/website/branches', visible: anyWebsiteCode },
  { key: 'team', href: '/website/team', visible: anyWebsiteCode },
  { key: 'services', href: '/website/services', visible: anyServiceCode },
  { key: 'company', href: '/website/company', visible: seesCompany },
  { key: 'qr', href: '/website/qr', visible: anyWebsiteCode },
];

export interface WebsiteScreen {
  readonly key: WebsiteScreenKey;
  /** Translated. */
  readonly label: string;
  readonly href: string;
}

/** The Website sections the signed-in user may open, in menu order. */
export function useWebsiteScreens(): readonly WebsiteScreen[] {
  const t = useTranslations('website.nav');
  const can = useCan();
  return SCREENS.filter((screen) => screen.visible(can)).map((screen) => ({
    key: screen.key,
    label: t(screen.key),
    href: screen.href,
  }));
}

/**
 * The section the path belongs to: `/website` itself is the overview, `/website/branches` and below the
 * branches. The most specific address wins.
 */
export function websiteScreenOf(
  screens: readonly WebsiteScreen[],
  pathname: string,
): WebsiteScreen | undefined {
  if (pathname !== '/website' && !pathname.startsWith('/website/')) return undefined;
  const nested = screens.find(
    (screen) =>
      screen.href !== '/website' &&
      (pathname === screen.href || pathname.startsWith(`${screen.href}/`)),
  );
  return nested ?? screens.find((screen) => screen.href === '/website');
}
