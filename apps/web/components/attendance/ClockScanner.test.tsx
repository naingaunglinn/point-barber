import { describe, expect, it, vi } from 'vitest';

// add-attendance-clock design D9 — "loaded with next/dynamic after the page is interactive", never on the server.
const dynamic = vi.hoisted(() => vi.fn((_loader: unknown, _options: unknown) => () => null));
vi.mock('next/dynamic', () => ({ default: dynamic }));

describe('add-attendance-clock · the scanner is loaded with next/dynamic', () => {
  it('Scenario: the shared QrScanner is imported lazily, with no server render', async () => {
    await import('./ClockScanner');
    expect(dynamic).toHaveBeenCalledTimes(1);
    const [loader, options] = dynamic.mock.calls[0] ?? [];
    expect(options).toStrictEqual({ ssr: false });
    expect(typeof loader).toBe('function');
  });
});
