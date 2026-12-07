'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { PublicBranchSummary } from '@point/shared';

// The public branches the page frame already loaded, for the error page (FE-SYS-02): a visitor can always call. The
// error boundary sits below the frame, so it reads them from here instead of asking the API again — which may be the
// very thing that failed. Outside the frame (nothing provided) the list is empty.
const SiteContactsContext = createContext<readonly PublicBranchSummary[]>([]);

export function SiteContactsProvider({
  branches,
  children,
}: Readonly<{ branches: readonly PublicBranchSummary[]; children: ReactNode }>) {
  return <SiteContactsContext.Provider value={branches}>{children}</SiteContactsContext.Provider>;
}

export const useSiteContacts = (): readonly PublicBranchSummary[] =>
  useContext(SiteContactsContext);
