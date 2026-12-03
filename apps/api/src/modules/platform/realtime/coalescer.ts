import { RT_COALESCE_MS } from '@point/shared';

import type { Clock } from '../../../common/clock/clock.js';
import type { RealtimeMessage } from './publisher.js';

// At most one `visit.*` / `sale.*` message per branch per second (ADR-008 · RT-1 ★ · design D5). A message
// that arrives 1,000 ms or more after the last emit of its branch is sent at once; a sooner one is held, a
// newer one replaces it, and one timer sends the held message when 1,000 ms have passed since the last emit.
// The clock is injected (CG-TIME-03). A held message keeps its own rooms.

interface BranchState {
  lastEmitAt: number | undefined;
  held: RealtimeMessage | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
}

export class BranchCoalescer {
  private readonly branches = new Map<string, BranchState>();

  constructor(
    private readonly clock: Clock,
    /** Where a held message goes when its second is over. */
    private readonly send: (message: RealtimeMessage) => void,
    private readonly windowMs: number = RT_COALESCE_MS,
  ) {}

  /** `'send'`: the caller sends it now. `'held'`: the coalescer sends it (or its newer replacement) later. */
  offer(branchId: string, message: RealtimeMessage): 'send' | 'held' {
    const now = this.clock.now().getTime();
    const state = this.branches.get(branchId) ?? {
      lastEmitAt: undefined,
      held: undefined,
      timer: undefined,
    };
    this.branches.set(branchId, state);
    if (
      state.held === undefined &&
      (state.lastEmitAt === undefined || now - state.lastEmitAt >= this.windowMs)
    ) {
      state.lastEmitAt = now;
      return 'send';
    }
    state.held = message;
    if (state.timer === undefined) {
      const wait = Math.max(0, (state.lastEmitAt ?? now) + this.windowMs - now);
      state.timer = setTimeout(() => {
        this.flush(state);
      }, wait);
    }
    return 'held';
  }

  /** Clears every timer (shutdown, tests); a held message is dropped — the clients' refetch covers it. */
  close(): void {
    for (const state of this.branches.values()) {
      if (state.timer !== undefined) clearTimeout(state.timer);
      state.timer = undefined;
      state.held = undefined;
    }
    this.branches.clear();
  }

  private flush(state: BranchState): void {
    const { held } = state;
    state.timer = undefined;
    state.held = undefined;
    if (held === undefined) return;
    state.lastEmitAt = this.clock.now().getTime();
    this.send(held);
  }
}
