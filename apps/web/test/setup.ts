import { afterEach, vi } from 'vitest';

import { staffColours } from '../lib/pwa/token-file';
import { takeUnrouted } from './unrouted';

// What next.config.ts inlines when Next.js builds (add-pwa-install design D2): the staff `--background` from the
// token file, for the manifest and the page head.
vi.stubEnv('POINT_PWA_BACKGROUND', staffColours().background);

// No test opens a socket: the page's realtime client is the fake, which the tests drive (add-realtime-gateway
// design D10). The test of the real client reads `./client` through `vi.importActual`.
vi.mock('../lib/realtime/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/realtime/client')>();
  return { ...actual, createRealtimeClient: () => new actual.FakeRealtimeClient() };
});

// A request that no route of the test's fetch mock names fails the test, even when the page caught the rejection.
afterEach(() => {
  const missed = takeUnrouted();
  if (missed.length > 0) throw new Error(`Unrouted fetch calls: ${missed.join(', ')}`);
});

// Component tests of the web app run in jsdom (`// @vitest-environment jsdom` at the top of the file); the
// other tests stay in node. Testing Library unmounts after each test only when `afterEach` is a global —
// Vitest globals are off — so the cleanup is registered here, where a DOM exists.
if (typeof document !== 'undefined') {
  const { cleanup } = await import('@testing-library/react');
  afterEach(cleanup);
  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver ??= ResizeObserverStub;
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
}
