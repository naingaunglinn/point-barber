'use client';

import { useCan } from '../session/grants';

// Who reaches what on the Website screens (AD-NAV-02 · AD-PERM-02 · P8-RULE-11 · owner WM1 ★ · proposal
// reading 1): the screens never show a control the API refuses. The UI only mirrors the API, which
// checks every request; the per-branch edit right comes from the overview (`branches[].editable`).

/** The two codes of the Website menu (permissions.json). */
export const WEBSITE_CODES = ['website.view', 'website.update'] as const;

export interface WebsiteAccess {
  /** Any `website.*` code at any scope: the menu, the overview and a branch screen. */
  readonly any: boolean;
  /** `website.update` at company scope (P8.WEB.02 / 12): the refresh button. */
  readonly company: boolean;
}

export function useWebsiteAccess(): WebsiteAccess {
  const can = useCan();
  return {
    any: WEBSITE_CODES.some((code) => can(code)),
    company: can('website.update', { level: 'company' }),
  };
}
