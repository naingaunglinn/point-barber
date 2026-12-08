'use client';

import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  formatDate,
  formatPhone,
  localized,
  normalizePhone,
  type PublicBranchSummary,
  type PublicSite,
} from '@point/shared';

import { textIn } from '../../lib/site/text-in';
import { SiteImage } from './SiteImage';
import { SiteLanguageSwitch } from './SiteLanguageSwitch';

// The footer of every page (FE-IA-06 · D-WEB-03 · FE-SEO-02 · proposal reading 7): the company name and logo,
// each public branch with its name, address and phone as a `tel:` link, the social links of the company, the
// language switch and the copyright line. The social links are every `http(s)` value the admin entered; the
// Viber value is a link only when it starts with `viber://`, otherwise plain text. Never a staff phone number or
// e-mail — the company's own contact fields are not shown here, only the branches'.
const KNOWN_SOCIAL = ['facebook', 'tiktok', 'instagram', 'youtube', 'viber', 'website'] as const;
type KnownSocial = (typeof KNOWN_SOCIAL)[number];
const isKnownSocial = (key: string): key is KnownSocial =>
  KNOWN_SOCIAL.some((known) => known === key);

const HTTP_LINK = /^https?:\/\//i;
const VIBER_LINK = /^viber:\/\//i;

function SocialItem({ name, value }: Readonly<{ name: string; value: string }>) {
  const t = useTranslations('site.layout.social');
  const label = isKnownSocial(name) ? t(name) : name;
  if (HTTP_LINK.test(value) || (name === 'viber' && VIBER_LINK.test(value))) {
    return (
      <a href={value} rel="noopener noreferrer" className="underline underline-offset-4">
        {label}
      </a>
    );
  }
  return name === 'viber' ? (
    <span>
      {label} · {value}
    </span>
  ) : null;
}

function BranchLine({ locale, branch }: Readonly<{ locale: Locale; branch: PublicBranchSummary }>) {
  const phone = branch.phone === null ? 'phone_invalid' : normalizePhone(branch.phone);
  const address = textIn(locale, branch.address_mm, branch.address_en);
  return (
    <li className="flex flex-col gap-1">
      <span className="font-semibold">{localized(branch, 'name', locale)}</span>
      {address === null ? null : <span className="text-muted-foreground">{address}</span>}
      {phone === 'phone_invalid' ? null : (
        <a href={`tel:${phone}`} className="underline underline-offset-4">
          {formatPhone(phone)}
        </a>
      )}
    </li>
  );
}

export function SiteFooter({ locale, site }: Readonly<{ locale: Locale; site: PublicSite }>) {
  const t = useTranslations('site');
  const { company } = site;
  const name = localized(company, 'name', locale);
  const year = formatDate(site.server_time, { locale }).split('/').at(-1) ?? '';
  const social = Object.entries(company.social_links).flatMap(([key, value]) =>
    typeof value === 'string' && value.trim() !== '' ? [{ key, value: value.trim() }] : [],
  );
  return (
    <footer className="border-t border-border bg-card" data-slot="site-footer">
      <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-6 px-4 py-8">
        <div className="flex items-center gap-3">
          {company.logo_url === null ? null : (
            <SiteImage
              src={company.logo_url}
              alt=""
              width={128}
              height={32}
              sizes="128px"
              className="h-8 w-auto"
            />
          )}
          <p className="font-display text-xl font-bold">{name}</p>
        </div>
        <section aria-label={t('layout.nav_branches')}>
          <ul className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            {site.branches.map((branch) => (
              <BranchLine key={branch.code} locale={locale} branch={branch} />
            ))}
          </ul>
        </section>
        {social.length === 0 ? null : (
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {social.map(({ key, value }) => (
              <li key={key}>
                <SocialItem name={key} value={value} />
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <SiteLanguageSwitch locale={locale} />
          <p className="text-muted-foreground">{t('layout.copyright', { year, company: name })}</p>
        </div>
      </div>
    </footer>
  );
}
