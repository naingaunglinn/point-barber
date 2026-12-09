// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getShell } from './get-shell';

// add-android-shell task 2.2 — platform-runtime spec "The page reaches the phone only through the
// bridge" (ADR-003 · AD-PWA-02 · API-AUD-02), with a fake `window.Capacitor`.
afterEach(() => vi.unstubAllGlobals());

describe('getShell', () => {
  it('Scenario: In Chrome — null, with no Capacitor on the page', () => {
    expect(getShell()).toBeNull();
  });

  it('is null when a Capacitor object says the page is not native (the Capacitor web runtime)', () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => false });
    expect(getShell()).toBeNull();
  });

  it.each([undefined, null, {}, { isNativePlatform: true }, 'native'])(
    'is null for a Capacitor that is not the runtime: %j',
    (value) => {
      vi.stubGlobal('Capacitor', value);
      expect(getShell()).toBeNull();
    },
  );

  it('Scenario: Inside the Windows app — the bridge of the object the window injects, not Capacitor', () => {
    vi.stubGlobal('__POINT_SHELL__', {
      capabilities: () => ({ print: { bluetooth: false }, client: 'windows-shell' }),
      openExternal: () => Promise.resolve(),
      onDeepLink: () => () => undefined,
    });
    expect(getShell()?.capabilities()).toStrictEqual({
      print: { bluetooth: false },
      client: 'windows-shell',
    });
  });

  it('Scenario: Inside the app — the bridge, with what it can do', () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true });
    expect(getShell()?.capabilities()).toStrictEqual({
      print: { bluetooth: true },
      share: { files: true },
      client: 'android-shell',
    });
  });
});
