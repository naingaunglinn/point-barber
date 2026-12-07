import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import v8 from 'node:v8';
import vm from 'node:vm';

import { describe, expect, it } from 'vitest';

import { decodeHeic } from './heic-decoder.js';

// add-attachments-upload task 2.1 / design R1 · R2 — the HEIC decode runs in a worker thread that ends
// after the file: the API's event loop stays free, and the decoder's memory goes back.
const HEIC = readFileSync(
  new URL('../../../../test/fixtures/images/gradient-3024x4032.heic', import.meta.url),
);
const PIXELS = 3024 * 4032;

const MB = 1024 * 1024;

// `gc()` without starting node with `--expose-gc`: the flag is set now, the function is read from a fresh context.
v8.setFlagsFromString('--expose-gc');
const gcFunction: unknown = vm.runInNewContext('gc');
function collectGarbage(): void {
  if (typeof gcFunction === 'function') Reflect.apply(gcFunction, undefined, []);
}

/**
 * The process RSS once it has stopped moving. Two things move it for a moment after a decode, and neither is a leak:
 * the worker answers BEFORE it ends, so for a few milliseconds its memory (about 180 MB here) is still counted
 * (a reading in that window is the noise of CI: +150 MB on one run, +140 MB on another, 0 on a quiet one); and the
 * 48 MB picture of the last decode stays until the garbage collector runs. So: collect, wait, and take the
 * reading only after four in a row (200 ms) lie within 16 MB of each other.
 */
async function settledRss(): Promise<number> {
  let last = Number.NEGATIVE_INFINITY;
  let steady = 0;
  for (let reading = 0; reading < 200 && steady < 4; reading += 1) {
    collectGarbage();
    await sleep(50);
    const now = process.memoryUsage().rss;
    steady = Math.abs(now - last) <= 16 * MB ? steady + 1 : 0;
    last = now;
  }
  return last;
}

describe('decodeHeic', () => {
  it('answers the upright pixels while the event loop goes on', async () => {
    let ticks = 0;
    const timer = setInterval(() => (ticks += 1), 10);
    const decoded = await decodeHeic(HEIC, PIXELS).finally(() => clearInterval(timer));
    expect(decoded).toMatchObject({ width: 3024, height: 4032 });
    expect(decoded.data.byteLength).toBe(PIXELS * 4);
    // A decode on this thread lets no timer run between its start and its end.
    expect(ticks).toBeGreaterThan(5);
  }, 60_000);

  it('a size one pixel over the limit is refused, the limit itself is not', async () => {
    await expect(decodeHeic(HEIC, PIXELS - 1)).rejects.toThrow('over the pixel limit');
    await expect(decodeHeic(HEIC, PIXELS)).resolves.toMatchObject({ width: 3024 });
  }, 60_000);

  it('a damaged file is refused, and the next file in the queue still decodes', async () => {
    const damaged = Buffer.from(HEIC);
    damaged.fill(0xff, damaged.indexOf('mdat') + 4); // the container reads, the picture does not
    const [bad, good] = await Promise.allSettled([
      decodeHeic(damaged, PIXELS),
      decodeHeic(HEIC, PIXELS),
    ]);
    expect(bad.status).toBe('rejected');
    expect(good.status).toBe('fulfilled');
  }, 60_000);

  it('repeated decodes of a large file do not grow the process (the worker gives its memory back)', async () => {
    // A `free` box makes the file 20 MB without changing the picture: what leaks is the copy of the FILE
    // a decoder keeps. Measured over 12 decodes (before the second-half change): 247 MB on the API's own thread, 51 MB with the worker.
    const padding = Buffer.alloc(20 * 1024 * 1024);
    padding.writeUInt32BE(padding.length, 0);
    padding.write('free', 4, 'latin1');
    const large = Buffer.concat([HEIC, padding]);
    // Only the SECOND half is measured, and only after the process has settled (see settledRss). Ten warm-up
    // decodes let the allocator reach its working size, and a busy CI runner can still show a one-time jump in
    // that time (194 MB on #142, 01/Dec/2026). A real leak keeps a copy of the file per decode, so the 12 decodes
    // after the mark add at least 12 x 20 MB = 240 MB; a plateau adds far less. The limit sits at half of the leak.
    for (let round = 0; round < 10; round += 1) await decodeHeic(large, PIXELS);
    const mark = await settledRss();
    for (let round = 0; round < 12; round += 1) await decodeHeic(large, PIXELS);
    expect((await settledRss()) - mark).toBeLessThan(120 * MB);
  }, 120_000);
});
