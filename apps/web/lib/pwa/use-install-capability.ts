'use client';

import { useEffect, useSyncExternalStore } from 'react';

import {
  SERVER_CAPABILITY,
  getCapability,
  startInstallCapability,
  subscribeCapability,
  type InstallCapability,
} from './install-capability';

/** Listens for `beforeinstallprompt` while the component is mounted (design D6 · task 3.2). */
export function useInstallListener(): void {
  useEffect(() => startInstallCapability(), []);
}

/** The install capability of this browser; the server render and the first client render agree (D6). */
export function useInstallCapability(): InstallCapability {
  return useSyncExternalStore(subscribeCapability, getCapability, () => SERVER_CAPABILITY);
}
