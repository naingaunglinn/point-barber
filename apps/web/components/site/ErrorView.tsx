'use client';

import { useLocale, useTranslations } from 'next-intl';

import { formatPhone, localized, normalizePhone } from '@point/shared';
import { Button } from '@point/ui';

import { useSiteContacts } from './SiteContacts';

// The error page of the site (FE-SYS-02): "Something went wrong on our side", a retry button and — when the frame
// had loaded them — the public branches' phone numbers, so a customer can always call.
export function ErrorView({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const t = useTranslations('site.system');
  const common = useTranslations('common.action');
  const raw = useLocale();
  const locale = raw === 'en' ? 'en' : 'my';
  const branches = useSiteContacts().flatMap((branch) => {
    const phone = branch.phone === null ? 'phone_invalid' : normalizePhone(branch.phone);
    return phone === 'phone_invalid' ? [] : [{ branch, phone }];
  });
  return (
    <div
      data-testid="site-error"
      className="mx-auto flex w-full max-w-[70rem] flex-col gap-4 px-4 py-12"
    >
      <h1 className="font-display text-3xl font-bold">{t('error_title')}</h1>
      <p className="text-base">{t('error_body')}</p>
      <div>
        <Button variant="primary" onClick={onRetry}>
          {common('retry')}
        </Button>
      </div>
      {branches.length === 0 ? null : (
        <ul className="flex flex-col gap-1 text-base">
          {branches.map(({ branch, phone }) => (
            <li key={branch.code}>
              {localized(branch, 'name', locale)} ·{' '}
              <a href={`tel:${phone}`} className="underline underline-offset-4">
                {formatPhone(phone)}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
