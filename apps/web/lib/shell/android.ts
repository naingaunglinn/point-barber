import { type ShellBridge, ShellPrintError } from '@point/shared';

import { nativeRuntime } from './capacitor';

// The ShellBridge of the Android app (ADR-003 action item 3 · add-android-shell design D5 · D3): the
// five functions map to Capacitor's plug-ins; nothing else of the phone is offered to the page. `print`
// and `shareFile` are wired with the printer plug-in (task 4.1) and the share sheet (task 4.6), which
// arrive with parts B1 and B2; until then they fail the way a printer error does and the page shows
// its warning.

/** Base64 of the bytes, in chunks so a long file does not overflow the call stack. */
function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const CHUNK = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCodePoint(...bytes.subarray(offset, offset + CHUNK));
  }
  return btoa(binary);
}

export const androidShell: ShellBridge = {
  capabilities: () => ({
    print: { bluetooth: true },
    share: { files: true },
    client: 'android-shell',
  }),

  print: () => Promise.reject(new ShellPrintError('failed')),

  // The paired-device list and the settings link come with the printer plug-in of task 4.1 (part B1's
  // follow-up); until then the page shows the list as unavailable.
  listPrinters: () => Promise.reject(new ShellPrintError('failed')),
  openSettings: () => Promise.reject(new Error('The settings link is not available yet')),

  async shareFile({ name, data }) {
    // Owner AS-B = A (design D11): the PDF is written to the cache directory and handed to the share
    // sheet; the file name is the receipt number, kept to safe characters.
    const plugins = nativeRuntime()?.Plugins;
    if (plugins?.Filesystem === undefined || plugins.Share === undefined) {
      throw new Error('The share plug-ins are not available');
    }
    const path = name.replaceAll(/[^\w.-]/g, '_');
    const written = await plugins.Filesystem.writeFile({
      path,
      data: toBase64(await data.arrayBuffer()),
      directory: 'CACHE',
    });
    await plugins.Share.share({ title: path, files: [written.uri] });
  },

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
