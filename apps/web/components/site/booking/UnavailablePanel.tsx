'use client';

import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { formatPhone, localized, normalizePhone, type PublicBranchSummary } from '@point/shared';

// "Booking unavailable" (FE-BK-16 · D-PLT-08 · API-AUTH-06): in maintenance mode, when the bot check cannot be
// reached or the connection is lost, the modal shows this one panel — the FE-BK-16 sentence and every public
// branch's phone as a `tel:` link — instead of the steps. The info pages keep working from cache.
export function UnavailablePanel({
  locale,
  branches,
}: Readonly<{ locale: Locale; branches: readonly PublicBranchSummary[] }>) {
  const system = useTranslations('site.system');
  const t = useTranslations('book.unavailable');
  const callable = branches.flatMap((branch) => {
    const phone = branch.phone === null ? 'phone_invalid' : normalizePhone(branch.phone);
    return phone === 'phone_invalid' ? [] : [{ branch, phone }];
  });
  return (
    <div
      role="alert"
      data-slot="booking-unavailable"
      className="flex flex-col gap-3 py-4 text-base"
    >
      <p className="text-lg font-semibold">{system('booking_unavailable')}</p>
      <ul className="flex flex-col gap-2">
        {callable.map(({ branch, phone }) => (
          <li key={branch.code}>
            <a
              href={`tel:${phone}`}
              className="inline-flex min-h-12 items-center gap-2 underline underline-offset-4"
              aria-label={t('call', { name: localized(branch, 'name', locale) })}
            >
              {localized(branch, 'name', locale)} · {formatPhone(phone)}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
