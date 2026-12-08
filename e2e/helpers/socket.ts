import type { Page } from '@playwright/test';

/**
 * The page's realtime socket: resolves when the page opens a WebSocket to the gateway at `/rt/`. Call it before the page is
 * opened (the event is not replayed), then `await` it before a spec triggers the event the page must show. A wait for any
 * `websocket` event also matches a socket of another path and lets a spec race the gateway (#362), so `point/no-inline-websocket-wait`
 * allows `waitForEvent('websocket')` in this file only.
 */
export function socketOpened(page: Page, timeout = 30_000): Promise<void> {
  return page
    .waitForEvent('websocket', {
      predicate: (socket) => new URL(socket.url()).pathname === '/rt/',
      timeout,
    })
    .then(() => undefined);
}
