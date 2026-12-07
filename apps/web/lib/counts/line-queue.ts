// One request per line in flight (add-stock-counts design D13 · task 6.4 · CN5 ★): a line saved on blur or Enter
// is sent as one PATCH with that line only; while a request for the line is on its way, a newer change of the
// same line waits for it and is then sent once, merged over any other change that waited (the newest value of
// each member wins). Different lines never wait for each other. `submit` resolves when the request that carried
// the change has been answered, and rejects with that request's error.

interface Waiter {
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

interface Slot<C> {
  running: boolean;
  queued: { change: C; waiters: Waiter[] } | null;
}

export class LineQueue<C> {
  private readonly slots = new Map<string, Slot<C>>();

  constructor(
    private readonly send: (itemId: string, change: C) => Promise<void>,
    private readonly merge: (older: C, newer: C) => C,
  ) {}

  /** Whether a request or a waiting change exists for the line. */
  busy(itemId: string): boolean {
    const slot = this.slots.get(itemId);
    return slot !== undefined && (slot.running || slot.queued !== null);
  }

  submit(itemId: string, change: C): Promise<void> {
    const slot = this.slots.get(itemId) ?? { running: false, queued: null };
    this.slots.set(itemId, slot);
    if (slot.running) {
      return new Promise<void>((resolve, reject) => {
        const waiter = { resolve, reject };
        slot.queued =
          slot.queued === null
            ? { change, waiters: [waiter] }
            : {
                change: this.merge(slot.queued.change, change),
                waiters: [...slot.queued.waiters, waiter],
              };
      });
    }
    return this.run(itemId, slot, change);
  }

  private async run(itemId: string, slot: Slot<C>, change: C): Promise<void> {
    slot.running = true;
    try {
      await this.send(itemId, change);
    } finally {
      slot.running = false;
      const next = slot.queued;
      slot.queued = null;
      if (next === null) {
        this.slots.delete(itemId);
      } else {
        // The waiting change goes out now; its callers settle with that request.
        this.run(itemId, slot, next.change).then(
          () => next.waiters.forEach((waiter) => waiter.resolve()),
          (error: unknown) => next.waiters.forEach((waiter) => waiter.reject(error)),
        );
      }
    }
  }
}
