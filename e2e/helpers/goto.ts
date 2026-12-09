import type { Page, Response } from '@playwright/test';

/**
 * `page.goto` that tries once more when Chromium answers `net::ERR_NETWORK_CHANGED`.
 *
 * Earlier cases of `edge.spec.ts` stop and start Compose containers (`web`, `postgres`); the Docker bridge then adds
 * and drops its virtual interfaces, Chromium's network-change notifier fires, and the first navigation after it can
 * fail once with that error (#423, #392, #430, #397). Any other error, and a second failure, still fail the test.
 */
export async function gotoAfterNetworkChange(page: Page, url: string): Promise<Response | null> {
  try {
    return await page.goto(url);
  } catch (error) {
    if (error instanceof Error && error.message.includes('net::ERR_NETWORK_CHANGED')) {
      return page.goto(url);
    }
    throw error;
  }
}
