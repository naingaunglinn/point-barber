import { createTranslator } from 'next-intl';

import { loadMessages, type Locale } from '@point/i18n';
import { formatPhone, localized, normalizePhone, type PublicBranchSummary } from '@point/shared';

// The no-script fallback of `/book` (FE-BK-16 · FE-BK-00): without JavaScript the booking modal cannot open, so the
// page says so in the FE-BK-16 wording and lists the public branches' phone numbers as `tel:` links. A browser with
// scripts never shows it. A plain server component, so it reads its text with `createTranslator` as the status page
// does: the server hook `useTranslations` needs the request config of next-intl, which the site does not have, and
// failed the whole page with "Couldn't find next-intl config file" (CI trace of #367).
export function BookNoscript({
  locale,
  branches,
}: Readonly<{ locale: Locale; branches: readonly PublicBranchSummary[] }>) {
  const t = createTranslator({
    locale,
    messages: { site: loadMessages(locale).site },
    namespace: 'site.system',
  });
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
