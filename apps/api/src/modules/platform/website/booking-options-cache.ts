import { Injectable } from '@nestjs/common';

// The booking-options cache port (add-website-management design D9 · system design §5): the 60-second
// cache of the public booking options belongs to add-public-booking-modal (#63), which binds the real
// `clear`; a closure write calls it after commit for its branch, and #62's `site.revalidate` handler
// calls it for a `branch:<code>` tag. `booking` binds the real `clear` through `BookingOptionsCacheHost`.
export abstract class BookingOptionsCache {
  /** Forgets the cached options of these branches (branch ids). */
  abstract clear(branchIds: readonly string[]): void;
}

/**
 * The binding point of the port (add-public-booking-modal design D4 · D1): `platform` cannot import `booking`, so
 * `booking` registers the real `clear` here at start-up — the pattern of `ClosureBookings.use`. Until it is
 * registered nothing is cached and `clear` does nothing.
 */
@Injectable()
export class BookingOptionsCacheHost extends BookingOptionsCache {
  private bound: ((branchIds: readonly string[]) => void) | undefined;

  /** Registers the function that drops the cached options of branches. */
  use(clear: (branchIds: readonly string[]) => void): void {
    this.bound = clear;
  }

  override clear(branchIds: readonly string[]): void {
    this.bound?.(branchIds);
  }
}
