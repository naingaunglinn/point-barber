import { Injectable } from '@nestjs/common';
import type { PublicBookingOptionsDto } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { BookingOptionsCacheHost } from '../../platform/index.js';

/** How long an options answer is kept (API-PUB-01 "short cache (60 s)" · owner PB3 ★). */
export const OPTIONS_CACHE_TTL_MS = 60_000;

// The in-process cache of P3.PUB.01 (add-public-booking-modal design D4 · API-PUB-03): one answer per branch and
// location for at most 60 seconds on the injected clock, single API instance (ADR-008, like the limiter). It also
// is the real `clear` of the port `BookingOptionsCache` (#61 design D9): a closure write and the `site.revalidate`
// handler drop a branch's answers through it. The HTTP answer itself stays `no-store`.
@Injectable()
export class PublicOptionsCache {
  private readonly entries = new Map<
    string,
    { readonly expires: number; readonly options: PublicBookingOptionsDto }
  >();

  constructor(private readonly clock: Clock) {}

  /** Registers `clear` as the binding of the platform port (called once, at module start). */
  bind(host: BookingOptionsCacheHost): void {
    host.use((branchIds) => this.clear(branchIds));
  }

  /** The kept answer of (branch, location) while it is young, else the freshly built one. */
  async get(
    branchId: string,
    location: number,
    build: () => Promise<PublicBookingOptionsDto>,
  ): Promise<PublicBookingOptionsDto> {
    const id = `${branchId}:${location}`;
    const now = this.clock.now().getTime();
    const kept = this.entries.get(id);
    if (kept !== undefined && kept.expires > now) return kept.options;
    const options = await build();
    this.entries.set(id, { expires: now + OPTIONS_CACHE_TTL_MS, options });
    return options;
  }

  /** Forgets the answers of these branches, both locations. */
  clear(branchIds: readonly string[]): void {
    for (const id of this.entries.keys()) {
      if (branchIds.some((branchId) => id.startsWith(`${branchId}:`))) this.entries.delete(id);
    }
  }
}
