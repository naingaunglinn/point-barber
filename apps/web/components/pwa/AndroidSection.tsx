'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import { Button } from '@point/ui';

import { promptInstall } from '../../lib/pwa/install-capability';

// The Android section of the install guide (add-pwa-install design D5 · PW9 · AD-PWA-01): while the browser
// offers its own install prompt, the *Install* button opens it; once the prompt is gone — or never came —
// the Chrome-menu steps. Either way the section ends with the step about the Android app, installed by the
// admin, with no download link (add-android-shell task 2.5 · AS4 · PW9). The screenshots of AD-LOGIN-05 are task 4.6.
export function AndroidSection({ canPrompt }: Readonly<{ canPrompt: boolean }>) {
  const t = useTranslations('install.android');
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="grid gap-3" data-testid="install-android">
      <h2 id={heading} className="text-lg font-semibold">
        {t('title')}
      </h2>
      {canPrompt ? (
        <>
          <div>
            <Button variant="primary" data-testid="install-button" onClick={() => promptInstall()}>
              {t('button')}
            </Button>
          </div>
          {/* No numbered steps while the button is shown, so the last step stands as a line of its own. */}
          <p data-testid="install-android-apk">{t('apk')}</p>
        </>
      ) : (
        <ol className="grid list-decimal gap-2 pl-6" data-testid="install-android-steps">
          <li>{t('step1')}</li>
          <li>{t('step2')}</li>
          <li>{t('step3')}</li>
          <li data-testid="install-android-apk">{t('apk')}</li>
        </ol>
      )}
    </section>
  );
}
