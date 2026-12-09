'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

// The iPhone section of the install guide (add-pwa-install design D5 · D-PLT-10 · ADR-005 · D-PAY-07 ·
// D-NTF-01): five steps, the last one being to sign in again inside the installed app, then the two notes
// — receipts are shared as PDF, notifications are under the bell.
export function IosSection() {
  const t = useTranslations('install.ios');
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="grid gap-3" data-testid="install-ios">
      <h2 id={heading} className="text-lg font-semibold">
        {t('title')}
      </h2>
      <ol className="grid list-decimal gap-2 pl-6" data-testid="install-ios-steps">
        <li>{t('step1')}</li>
        <li>{t('step2')}</li>
        <li>{t('step3')}</li>
        <li>{t('step4')}</li>
        <li>{t('step5')}</li>
      </ol>
      <p className="text-sm text-muted-foreground">{t('notePrint')}</p>
      <p className="text-sm text-muted-foreground">{t('noteBell')}</p>
    </section>
  );
}
