import { type ShellBridge, ShellPrintError } from '@point/shared';

import { nativeRuntime } from './capacitor';

// The ShellBridge of the Android app (ADR-003 action item 3 · add-android-shell design D5 · D3): the
// five functions map to Capacitor's plug-ins; nothing else of the phone is offered to the page. `print`
// and `shareFile` are wired with the printer plug-in (task 4.1) and the share sheet (task 4.6), which
// arrive with parts B1 and B2; until then they fail the way a printer error does and the page shows
// its warning.

export const androidShell: ShellBridge = {
  capabilities: () => ({
    print: { bluetooth: true },
    share: { files: true },
    client: 'android-shell',
  }),

  print: () => Promise.reject(new ShellPrintError('failed')),

  async openExternal(url) {
    // `https:` only (design D3): file:, http:, javascript:, intent: and custom schemes are refused.
    if (!URL.canParse(url) || new URL(url).protocol !== 'https:') {
      throw new Error('openExternal refuses an address that is not https:');
    }
    const browser = nativeRuntime()?.Plugins?.Browser;
    if (browser === undefined) throw new Error('The browser plug-in is not available');
    await browser.open({ url });
  },

  onDeepLink(handler) {
    const app = nativeRuntime()?.Plugins?.App;
    if (app === undefined) return () => undefined;
    const handle = app.addListener('appUrlOpen', ({ url }) => {
      if (url.startsWith('point://')) handler(url);
    });
    return () => {
      void handle.then((registered) => registered.remove());
    };
  },
};
