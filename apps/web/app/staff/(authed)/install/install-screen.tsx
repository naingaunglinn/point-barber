'use client';

import { useTranslations } from 'next-intl';

import { PageHeader } from '@point/ui';

import { AndroidSection } from '../../../../components/pwa/AndroidSection';
import { IosSection } from '../../../../components/pwa/IosSection';
import { useInstallCapability } from '../../../../lib/pwa/use-install-capability';

// The install guide (add-pwa-install design D5 · AD-LOGIN-05 · AD-NAV-07 · PW7 · PW8): both device groups'
// steps on one page, the device's own first — chosen by feature detection only (AD-PWA-02), never the user
// agent. Inside the installed app it says so and shows no steps. The page title is the screen's name
// (WCAG 2.4.2 · AD-A11Y-01).
export function InstallScreen() {
  const t = useTranslations('install');
  const { canPrompt, hint, installed } = useInstallCapability();
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="install">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      {installed ? (
        <p data-testid="install-installed">{t('installed')}</p>
      ) : hint === 'ios' ? (
        <>
          <IosSection />
          <AndroidSection canPrompt={canPrompt} />
        </>
      ) : (
        <>
          <AndroidSection canPrompt={canPrompt} />
          <IosSection />
        </>
      )}
    </div>
  );
}
