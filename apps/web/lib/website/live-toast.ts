'use client';

import { useTranslations } from 'next-intl';

import { toast } from '@point/ui';

import { navigation } from '../session/navigate';

// The "Saved — live on the website" toast of every website save (AD-WEB-01 · AD-TOAST-01 · design D15):
// the sentence and *View on website*, which opens the site address (`site_origin` of P8.WEB.01) plus the
// page the save changed — the home page, or a branch page (`/branches/<code>`).

/** The address *View on website* opens: the origin and the path of the page that changed. */
export function siteUrl(siteOrigin: string, path = '/'): string {
  return `${siteOrigin.replace(/\/+$/, '')}${path === '/' ? '' : path}`;
}

/**
 * Shows the toast; `path` is `/` (home) or `/branches/<code>`. Without a site address (a company editor with no
 * website code cannot read the overview) the sentence is shown alone.
 */
export function useLiveToast(): (siteOrigin: string | undefined, path?: string) => void {
  const t = useTranslations('website');
  return (siteOrigin, path = '/') =>
    siteOrigin === undefined
      ? toast.success(t('toast.live'))
      : toast.success(t('toast.live'), {
          label: t('action.view_on_website'),
          onPress: () => navigation.open(siteUrl(siteOrigin, path)),
        });
}
