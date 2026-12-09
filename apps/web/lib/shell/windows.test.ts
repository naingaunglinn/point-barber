// @vitest-environment jsdom
import { ShellPrintError } from '@point/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { windowsShell } from './windows';

// add-windows-shell task 2.3 (the web side) — platform-runtime spec "The hosted page may call exactly the three
// bridge functions" (ADR-003 · AD-PWA-02 · API-AUD-02 · WS-C), with a fake `window.__POINT_SHELL__`.
const CAPABILITIES = { print: { bluetooth: false }, client: 'windows-shell' };

function inject(overrides: Record<string, unknown> = {}) {
  const openExternal = vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined);
  const remove = vi.fn<() => void>();
  const onDeepLink = vi
    .fn<(handler: (url: string) => void) => () => void>()
    .mockReturnValue(remove);
  vi.stubGlobal('__POINT_SHELL__', {
    capabilities: () => CAPABILITIES,
    openExternal,
    onDeepLink,
    ...overrides,
  });
  return { openExternal, onDeepLink, remove };
}
afterEach(() => vi.unstubAllGlobals());

describe('windowsShell', () => {
  it('Scenario: The bridge answers inside the window — no Bluetooth print and the windows-shell client', () => {
    inject();
    expect(windowsShell()?.capabilities()).toStrictEqual({
      print: { bluetooth: false },
      client: 'windows-shell',
    });
  });

  it('is undefined in a browser, with no object on the page', () => {
    expect(windowsShell()).toBeUndefined();
  });

  it.each([
    ['a string', 'windows'],
    ['an object without the three functions', { capabilities: () => CAPABILITIES }],
    [
      'capabilities that name another client',
      { capabilities: () => ({ ...CAPABILITIES, client: 'android-shell' }) },
    ],
    [
      'capabilities without the print answer',
      { capabilities: () => ({ client: 'windows-shell' }) },
    ],
    ['capabilities that are not an object', { capabilities: () => 'windows-shell' }],
  ])('is undefined for %s', (_name, value) => {
    vi.stubGlobal('__POINT_SHELL__', value);
    expect(windowsShell()).toBeUndefined();
  });

  it('opens an https address through the window, and refuses every other address before the window sees it', async () => {
    const { openExternal } = inject();
    const shell = windowsShell();
    await shell?.openExternal('https://www.facebook.com/point.test');
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://www.facebook.com/point.test');
    for (const url of [
      'file:///C:/',
      'http://app.point.test/',
      'javascript:alert(1)',
      'not an address',
    ]) {
      await expect(shell?.openExternal(url)).rejects.toThrow('https:');
    }
    expect(openExternal).toHaveBeenCalledTimes(1);
  });

  it('passes the point:// links on and nothing else, and hands back the remover', () => {
    const { onDeepLink, remove } = inject();
    const received: string[] = [];
    const stop = windowsShell()?.onDeepLink((url) => received.push(url));
    const handler = onDeepLink.mock.calls[0]?.[0];
    handler?.('point://auth/handoff?done=1&code=abc');
    handler?.('https://app.point.test/');
    expect(received).toStrictEqual(['point://auth/handoff?done=1&code=abc']);
    stop?.();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('a print call fails the way a printer error does (the app offers no printing)', async () => {
    inject();
    const shell = windowsShell();
    await expect(
      shell?.print({ image: '', printer: { address: '00:11:22:33:44:55' } }),
    ).rejects.toBeInstanceOf(ShellPrintError);
  });
});
