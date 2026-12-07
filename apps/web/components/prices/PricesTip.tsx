'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@point/ui';

// The first-use tip of the price editor (AD-HELP-03 · add-service-prices task 9.6): at most three steps,
// dismissible, remembered per user and device in `localStorage` under `tip.prices.<user_id>`. Storage can be
// blocked or full, so every read and write is wrapped: without it the tip simply shows each time.

const key = (userId: string) => `tip.prices.${userId}`;

function seen(userId: string): boolean {
  try {
    return window.localStorage.getItem(key(userId)) === '1';
  } catch {
    return false;
  }
}

function remember(userId: string): void {
  try {
    window.localStorage.setItem(key(userId), '1');
  } catch {
    // Storage is blocked: the tip shows again next time.
  }
}

export function PricesTip({ userId }: Readonly<{ userId: string }>) {
  const t = useTranslations('prices.tip');
  const [open, setOpen] = useState(() => !seen(userId));
  // Without the signed-in user there is no key to remember the tip under.
  if (!open || userId === '') return null;
  return (
    <aside
      className="flex flex-col gap-2 rounded-lg border border-border bg-muted p-4"
      aria-label={t('title')}
      data-testid="prices-tip"
    >
      <p className="font-semibold">{t('title')}</p>
      <ol className="list-decimal ps-5 text-sm">
        <li>{t('step1')}</li>
        <li>{t('step2')}</li>
        <li>{t('step3')}</li>
      </ol>
      <div>
        <Button
          variant="ghost"
          onClick={() => {
            remember(userId);
            setOpen(false);
          }}
          data-testid="prices-tip-dismiss"
        >
          {t('dismiss')}
        </Button>
      </div>
    </aside>
  );
}
