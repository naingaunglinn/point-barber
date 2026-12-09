import { type ShellBridge, type ShellCapabilities, ShellPrintError } from '@point/shared';

// The ShellBridge of the Windows app (ADR-003 action item 3 · add-windows-shell design D6 · D7 · owner
// WS-C = A). The window defines `window.__POINT_SHELL__` before the page's own scripts run; it holds exactly the
// three functions of the bridge (`capabilities`, `openExternal`, `onDeepLink`) and the web bundle carries no
// Tauri package. A page that is not inside the Windows app finds no such object, and the object is trusted only
// when its capabilities read as the Windows app's (`client: 'windows-shell'`).

interface InjectedShell {
  capabilities(): unknown;
  openExternal(url: string): Promise<void>;
  onDeepLink(handler: (url: string) => void): () => void;
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

const isInjected = (value: unknown): value is InjectedShell =>
  isObject(value) &&
  ['capabilities', 'openExternal', 'onDeepLink'].every(
    (name) => typeof Reflect.get(value, name) === 'function',
  );

/** What the window answers, read without a cast; anything else is not the Windows app. */
function windowsCapabilities(value: unknown): ShellCapabilities | undefined {
  if (!isObject(value)) return undefined;
  const print: unknown = Reflect.get(value, 'print');
  const bluetooth: unknown = isObject(print) ? Reflect.get(print, 'bluetooth') : undefined;
  if (Reflect.get(value, 'client') !== 'windows-shell' || typeof bluetooth !== 'boolean') {
    return undefined;
  }
  return { print: { bluetooth }, client: 'windows-shell' };
}

/** The bridge inside the Windows app; `undefined` in a browser or in any other shell. */
export function windowsShell(): ShellBridge | undefined {
  const injected: unknown = Reflect.get(globalThis, '__POINT_SHELL__');
  if (!isInjected(injected)) return undefined;
  const capabilities = windowsCapabilities(injected.capabilities());
  if (capabilities === undefined) return undefined;
  return {
    capabilities: () => capabilities,
    // The app offers no Bluetooth printing (`print.bluetooth` is false), so no screen calls this.
    print: () => Promise.reject(new ShellPrintError('failed')),
    async openExternal(url) {
      // `https:` only here too, so a refused address never reaches the window's command (design D6).
      if (!URL.canParse(url) || new URL(url).protocol !== 'https:') {
        throw new Error('openExternal refuses an address that is not https:');
      }
      await injected.openExternal(url);
    },
    onDeepLink: (handler) =>
      injected.onDeepLink((url) => {
        if (url.startsWith('point://')) handler(url);
      }),
  };
}
