import type { NextConfig } from 'next';

import { staffColours } from './lib/pwa/token-file';

// One Next.js app serves both hosts; proxy.ts picks the route tree (ADR-001 · design D11).
// `standalone` is what the web image runs (ADR-006).
// `agentRules: false`: `next dev` writes no AGENTS.md / CLAUDE.md into apps/web when it detects an
// AI agent. Claude Code would load those files as instructions; its instructions come only from the
// repository's CLAUDE.md and the coding guideline (design D17).
// `globalNotFound`: each route tree has its own root layout (add-shared-ui-components design D1), so
// the 404 of an unmatched URL is app/global-not-found.tsx. `transpilePackages`: @point/i18n and
// @point/ui ship their TypeScript sources.
// `experimental.useCache` (add-public-website-pages design D6): the site's loaders are `'use cache'` functions
// (lib/site/loaders.ts), refreshed by tag and by the `site` profile — stale 60 s, a fresh fetch after 300 s, gone
// after 3,600 s; the staff tree reads the session on every request and uses no cache (R1). The global
// `cacheComponents` flag is NOT on: it makes `notFound()` stream a 200 (AD-IMPL-06 `/dev/ui` 404) and keeps the
// previous staff page mounted but hidden on a client navigation (two `branch-field-code` after a redirect).
const nextConfig: NextConfig = {
  output: 'standalone',
  agentRules: false,
  cacheLife: { site: { stale: 60, revalidate: 300, expire: 3600 } },
  transpilePackages: ['@point/i18n', '@point/ui'],
  // `pnpm dev` behind Caddy (local-setup.md): the browser opens the dev server through the two local
  // hosts, which Next.js 16 blocks for its dev resources (/_next/hmr) unless they are listed — the page
  // then never hydrates. Development only; a production build ignores it.
  allowedDevOrigins: ['app.point.test', 'point.test'],
  experimental: { globalNotFound: true, useCache: true },
  // The manifest and the page head take their colour from the token file (add-pwa-install design D2).
  env: { POINT_PWA_BACKGROUND: staffColours().background },
};

export default nextConfig;
