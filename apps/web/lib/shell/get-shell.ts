import type { ShellBridge } from '@point/shared';

import { androidShell } from './android';
import { nativeRuntime } from './capacitor';
import { windowsShell } from './windows';

/**
 * The bridge of the app the page runs in, or `null` in a browser (the "PWA path"). Chosen by what the
 * page can see, never by the user agent (AD-PWA-02): the object the Windows app injects, or Capacitor's runtime
 * inside the Android app.
 */
export function getShell(): ShellBridge | null {
  return windowsShell() ?? (nativeRuntime() === undefined ? null : androidShell);
}
