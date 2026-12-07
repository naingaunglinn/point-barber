import { describe, expect, it } from 'vitest';

import { LineQueue } from './line-queue';

// add-stock-counts task 6.4 — CN5 ★: one request per line in flight, a newer value waits for it.
interface Change {
  quantity?: number;
  note?: string;
}

function setup(fail: (itemId: string, change: Change) => boolean = () => false) {
  const sent: { itemId: string; change: Change; release: () => void }[] = [];
  const queue = new LineQueue<Change>(
    (itemId, change) =>
      new Promise<void>((resolve, reject) => {
        sent.push({
          itemId,
          change,
          release: () => (fail(itemId, change) ? reject(new Error('refused')) : resolve()),
        });
      }),
    (older, newer) => ({ ...older, ...newer }),
  );
  return { queue, sent };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('LineQueue', () => {
  it('sends a change at once when the line has no request in flight', async () => {
    const { queue, sent } = setup();
    const done = queue.submit('a', { quantity: 4 });
    expect(sent.map((call) => call.change)).toStrictEqual([{ quantity: 4 }]);
    sent[0]?.release();
    await done;
    expect(queue.busy('a')).toBe(false);
  });

  it('holds a newer change of the same line until the first request is answered, then sends the newest once', async () => {
    const { queue, sent } = setup();
    const first = queue.submit('a', { quantity: 4 });
    const second = queue.submit('a', { quantity: 5 });
    const third = queue.submit('a', { quantity: 6, note: 'x' });
    expect(sent).toHaveLength(1);
    expect(queue.busy('a')).toBe(true);
    sent[0]?.release();
    await first;
    await tick();
    expect(sent.map((call) => call.change)).toStrictEqual([
      { quantity: 4 },
      { quantity: 6, note: 'x' },
    ]);
    sent[1]?.release();
    await Promise.all([second, third]);
    expect(queue.busy('a')).toBe(false);
  });

  it('does not make one line wait for another', () => {
    const { queue, sent } = setup();
    void queue.submit('a', { quantity: 1 });
    void queue.submit('b', { quantity: 2 });
    expect(sent.map((call) => call.itemId)).toStrictEqual(['a', 'b']);
  });

  it('rejects the caller of a refused request and still sends the waiting change', async () => {
    const { queue, sent } = setup((_id, change) => change.quantity === 4);
    const first = queue.submit('a', { quantity: 4 });
    const second = queue.submit('a', { quantity: 5 });
    sent[0]?.release();
    await expect(first).rejects.toThrow('refused');
    await tick();
    expect(sent).toHaveLength(2);
    sent[1]?.release();
    await expect(second).resolves.toBeUndefined();
  });
});
