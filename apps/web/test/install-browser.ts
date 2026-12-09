import { cleanup } from '@testing-library/react';
import { vi } from 'vitest';

import { startInstallCapability } from '../lib/pwa/install-capability';

// What the install tests fake of a browser (add-pwa-install design D9): the `beforeinstallprompt` event Chrome
// fires, `navigator.standalone` of an iPhone and `display-mode: standalone` of an installed app. jsdom has none.

/** A `beforeinstallprompt` event with a spy for `prompt()` and an answer to `userChoice`. */
export function promptEvent() {
  const prompt = vi.fn(() => Promise.resolve());
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  });
  return { event, prompt };
}

export interface FakeBrowser {
  /** `display-mode: standalone` matches (the installed app on Android). Default false. */
  readonly standalone?: boolean;
  /** The viewport width for `(min-width: Npx)` queries. Default 360, a phone. */
  readonly width?: number;
  /** `navigator.standalone` as Safari on an iPhone defines it; absent elsewhere. */
  readonly navigatorStandalone?: boolean;
}

/**
 * Sets up the fake browser and starts the listener the session layer starts. Returns the teardown, which
 * unmounts first, so call it in `afterEach` — and again before a test that needs another browser (the
 * capability is read when the listener starts, as `navigator.standalone` never changes on a page).
 */
export function installBrowser({
  standalone = false,
  width = 360,
  navigatorStandalone,
}: FakeBrowser = {}): () => void {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
    return {
      matches: query === '(display-mode: standalone)' ? standalone : width >= min,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  });
  if (navigatorStandalone !== undefined) {
    Object.defineProperty(navigator, 'standalone', {
      value: navigatorStandalone,
      configurable: true,
    });
  }
  const stop = startInstallCapability();
  return () => {
    cleanup();
    stop();
    Reflect.deleteProperty(navigator, 'standalone');
    vi.unstubAllGlobals();
  };
}
