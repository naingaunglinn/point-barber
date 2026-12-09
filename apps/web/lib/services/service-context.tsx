'use client';

import { createContext, useContext } from 'react';

import type { ServiceDto, WarningDto } from '@point/shared';

// The service the page frame loaded, for the tab under it (add-service-catalogue design D11): one request
// for the header and the tab. `reload` loads it again and throws when that fails (the conflict alert's
// Reload shows why).

export interface ServicePage {
  readonly service: ServiceDto;
  readonly reload: () => Promise<ServiceDto>;
  /** The warnings the last save answered with, shown under the form until the next save (D-BKG-19). */
  readonly setWarnings: (warnings: readonly WarningDto[]) => void;
}

const ServiceContext = createContext<ServicePage | null>(null);

export const ServiceProvider = ServiceContext.Provider;

export function useServicePage(): ServicePage {
  const page = useContext(ServiceContext);
  if (page === null) throw new Error('useServicePage needs the service page frame');
  return page;
}
