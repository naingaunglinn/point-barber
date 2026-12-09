'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { Button, TABLET, useMinWidth } from '@point/ui';

import { useInstallCapability } from '../../lib/pwa/use-install-capability';

/** The device-storage flag that the tip was offered (add-pwa-install design D7 · PW10). */
export const INSTALL_TIP_KEY = 'point.installTip.shown';

// Device storage can be blocked or cleared (a private window, iOS clearing it): a read that fails counts as
// "not shown yet" and a write that fails changes nothing — the worst case is that the tip shows once more
// (proposal reading 4). Today never breaks because of it.
function wasShown(): boolean {
  try {
    return window.localStorage.getItem(INSTALL_TIP_KEY) !== null;
  } catch {
    return false;
  }
}

function markShown(): void {
  try {
    window.localStorage.setItem(INSTALL_TIP_KEY, '1');
  } catch {
    // Not remembered: the tip may show again on this device.
  }
}

// The first-login tip (AD-LOGIN-05 · AD-LAY-03 · D-AUTH-01 · PW10): a dismissible card in the page content
// of Today, offered once per device — only below 768 px, outside the installed app and while the browser
// offers its install prompt (an iPhone never does, so it gets none). It is remembered when it is first
// shown, so leaving the page counts as "offered once". Not a banner: it sits above the visits list.
export function InstallTip() {
  const { canPrompt, installed } = useInstallCapability();
  // Nothing else is read until the browser offers the install, so Today costs nothing where it never does.
  return canPrompt && !installed ? <OfferedTip /> : null;
}

function OfferedTip() {
  const t = useTranslations('install.tip');
  const titleId = useId();
  const wide = useMinWidth(TABLET);
  const [state, setState] = useState<'waiting' | 'shown' | 'hidden'>('waiting');
  const eligible = !wide;

  useEffect(() => {
    if (state !== 'waiting' || !eligible) return;
    if (wasShown()) {
      setState('hidden');
      return;
    }
    markShown();
    setState('shown');
  }, [eligible, state]);

  if (state !== 'shown' || wide) return null;
  return (
    <section
      aria-labelledby={titleId}
      className="grid gap-3 rounded-md border border-border bg-card p-4"
      data-testid="install-tip"
    >
      <p id={titleId} className="font-semibold">
        {t('title')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Link
          href="/install"
          data-testid="install-tip-show"
          className="inline-flex min-h-12 items-center justify-center rounded-md border border-transparent bg-primary px-4 py-1 text-center text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          {t('show')}
        </Link>
        <Button data-testid="install-tip-dismiss" onClick={() => setState('hidden')}>
          {t('dismiss')}
        </Button>
      </div>
    </section>
  );
}
