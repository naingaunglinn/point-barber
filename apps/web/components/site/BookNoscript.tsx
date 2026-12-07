import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { formatPhone, localized, normalizePhone, type PublicBranchSummary } from '@point/shared';

// The no-script fallback of `/book` (FE-BK-16 · FE-BK-00): without JavaScript the booking modal cannot open, so the
// page says so in the FE-BK-16 wording and lists the public branches' phone numbers as `tel:` links. A browser with
// scripts never shows it.
export function BookNoscript({
  locale,
  branches,
}: Readonly<{ locale: Locale; branches: readonly PublicBranchSummary[] }>) {
  const t = useTranslations('site.system');
  const callable = branches.flatMap((branch) => {
    const phone = branch.phone === null ? 'phone_invalid' : normalizePhone(branch.phone);
    return phone === 'phone_invalid' ? [] : [{ branch, phone }];
  });
  return (
    <noscript>
      <div data-slot="book-noscript" className="mx-auto w-full max-w-[70rem] px-4 py-6 text-base">
        <p className="font-semibold">{t('booking_unavailable')}</p>
        <ul className="mt-2 flex flex-col gap-1">
          {callable.map(({ branch, phone }) => (
            <li key={branch.code}>
              {localized(branch, 'name', locale)} ·{' '}
              <a href={`tel:${phone}`} className="underline underline-offset-4">
                {formatPhone(phone)}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </noscript>
  );
}
