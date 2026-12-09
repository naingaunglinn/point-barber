// @vitest-environment jsdom
import { ShellPrintError } from '@point/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { androidShell } from './android';

// add-android-shell tasks 2.2 and 3.3 (the bridge side) — `openExternal` for `https:` only, the deep
// link of `point://`, with mocked Capacitor plug-ins (design D3 · D5 · reading 6).
const open = vi.fn<(options: { url: string }) => Promise<void>>();
const remove = vi.fn<() => Promise<void>>();
let listener: ((data: { url: string }) => void) | undefined;

beforeEach(() => {
  open.mockReset();
  open.mockResolvedValue(undefined);
  remove.mockReset();
  remove.mockResolvedValue(undefined);
  listener = undefined;
  vi.stubGlobal('Capacitor', {
    isNativePlatform: () => true,
    Plugins: {
      Browser: { open },
      App: {
        addListener: (event: string, next: (data: { url: string }) => void) => {
          expect(event).toBe('appUrlOpen');
          listener = next;
          return Promise.resolve({ remove });
        },
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('androidShell.openExternal', () => {
  it('opens an https address in the browser plug-in', async () => {
    await androidShell.openExternal('https://www.facebook.com/pointbarbershop');
    expect(open).toHaveBeenCalledWith({ url: 'https://www.facebook.com/pointbarbershop' });
  });

  it.each([
    'file:///sdcard/',
    'http://example.test/',
    'javascript:alert(1)',
    'intent://scan/#Intent;scheme=zxing;end',
    'point://auth/handoff',
    'not an address',
    '',
  ])('Scenario: openExternal refuses %j and nothing opens', async (url) => {
    await expect(androidShell.openExternal(url)).rejects.toThrow();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('androidShell.onDeepLink', () => {
  it('hands every point:// link to the handler and ignores other addresses', () => {
    const handler = vi.fn<(url: string) => void>();
    androidShell.onDeepLink(handler);
    listener?.({ url: 'point://auth/handoff?done=1' });
    listener?.({ url: 'https://evil.test/' });
    expect(handler.mock.calls).toStrictEqual([['point://auth/handoff?done=1']]);
  });

  it('returns a remover that unregisters the listener', async () => {
    const stop = androidShell.onDeepLink(vi.fn());
    stop();
    await Promise.resolve();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('the functions of later parts', () => {
  it('print fails like a printer error until the printer plug-in is wired (part B1)', async () => {
    await expect(
      androidShell.print({ image: 'AAAA', printer: { address: '00:11:22:33:44:55' } }),
    ).rejects.toBeInstanceOf(ShellPrintError);
  });
});

describe('androidShell.shareFile (task 4.6 · owner AS-B = A)', () => {
  const writeFile =
    vi.fn<
      (options: { path: string; data: string; directory: 'CACHE' }) => Promise<{ uri: string }>
    >();
  const share = vi.fn<(options: { title: string; files: string[] }) => Promise<unknown>>();
  const pdf = {
    type: 'application/pdf',
    arrayBuffer: () => Promise.resolve(new Uint8Array([37, 80, 68, 70]).buffer),
  };
  beforeEach(() => {
    writeFile.mockReset();
    writeFile.mockResolvedValue({ uri: 'file:///cache/B3-2026-OCT-00001.pdf' });
    share.mockReset();
    share.mockResolvedValue({});
    vi.stubGlobal('Capacitor', {
      isNativePlatform: () => true,
      Plugins: { Filesystem: { writeFile }, Share: { share } },
    });
  });

  it('writes the PDF into the cache directory and hands the file to the share sheet', async () => {
    await androidShell.shareFile?.({
      name: 'B3-2026-OCT-00001.pdf',
      mime: 'application/pdf',
      data: pdf,
    });
    expect(writeFile).toHaveBeenCalledWith({
      path: 'B3-2026-OCT-00001.pdf',
      data: btoa('%PDF'),
      directory: 'CACHE',
    });
    expect(share).toHaveBeenCalledWith({
      title: 'B3-2026-OCT-00001.pdf',
      files: ['file:///cache/B3-2026-OCT-00001.pdf'],
    });
  });

  it('keeps the file name to safe characters', async () => {
    await androidShell.shareFile?.({ name: '../a b/c.pdf', mime: 'application/pdf', data: pdf });
    expect(writeFile.mock.calls[0]?.[0].path).toBe('.._a_b_c.pdf');
  });

  it('fails when the share plug-ins are not there', async () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, Plugins: {} });
    await expect(
      androidShell.shareFile?.({ name: 'a.pdf', mime: 'application/pdf', data: pdf }),
    ).rejects.toThrow();
  });
});
