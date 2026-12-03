import { type Locale, loadMessages } from '@point/i18n';
import { FormatProvider } from '@point/ui';
import { type RenderOptions, type RenderResult, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';

import { MmtNowContext } from '../lib/site/use-mmt-now';

// Renders a piece of the public site inside the providers of the site layout (design D7): the page language and
// its texts, the website formats (`Ks` in both languages) and a fixed browser clock — Monday 05/Oct/2026 10:00 AM
// in Yangon, the day of the scenario rows. `now: null` is the server render, before the browser knows the time.
// Component tests only (jsdom).
export const SITE_NOW = '2026-10-05T10:00:00+06:30';

export function renderSite(
  ui: ReactElement,
  {
    locale = 'en',
    now = SITE_NOW,
    ...options
  }: RenderOptions & { readonly locale?: Locale; readonly now?: string | null } = {},
): RenderResult {
  return render(ui, {
    wrapper: ({ children }) => (
      <NextIntlClientProvider
        locale={locale}
        messages={loadMessages(locale)}
        timeZone="Asia/Yangon"
      >
        <FormatProvider locale={locale} profile="site">
          <MmtNowContext.Provider value={now === null ? null : new Date(now)}>
            {children}
          </MmtNowContext.Provider>
        </FormatProvider>
      </NextIntlClientProvider>
    ),
    ...options,
  });
}
