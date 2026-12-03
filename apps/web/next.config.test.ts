import { describe, expect, it } from 'vitest';

import nextConfig from './next.config';

// Technical guarantee, no spec scenario (design D17): Claude Code's instructions come only from the
// repository's CLAUDE.md and the coding guideline, never from files `next dev` writes.
describe('apps/web/next.config.ts', () => {
  it('stops next dev from writing AGENTS.md and CLAUDE.md for AI agents', () => {
    expect(nextConfig.agentRules).toBe(false);
  });

  // add-shared-ui-components task 1.11: one root layout per tree; the 404 of an unmatched URL (the
  // refused paths of proxy.ts) is app/global-not-found.tsx, which needs this flag.
  it('turns on the global not-found page', () => {
    expect(nextConfig.experimental?.globalNotFound).toBe(true);
  });

  // add-public-website-pages task 4.1 (design D6 · ADR-006): the cache of the site's loaders and its profile —
  // the 5-minute fallback is `revalidate`.
  it('turns on the cache directive without cacheComponents and defines the site cache profile', () => {
    expect(nextConfig.experimental?.useCache).toBe(true);
    expect(nextConfig.cacheComponents).toBeUndefined();
    expect(nextConfig.cacheLife).toEqual({ site: { stale: 60, revalidate: 300, expire: 3600 } });
  });
});
