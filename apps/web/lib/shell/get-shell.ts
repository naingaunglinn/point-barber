import type { ShellBridge } from '@point/shared';

import { androidShell } from './android';
import { nativeRuntime } from './capacitor';

/**
 * The bridge of the app the page runs in, or `null` in a browser (the "PWA path"). Chosen by what the
 * page can see, never by the user agent (AD-PWA-02). The Windows app's injected object joins here with
 * add-windows-shell (#74).
 */
export function getShell(): ShellBridge | null {
  return nativeRuntime() === undefined ? null : androidShell;
}
