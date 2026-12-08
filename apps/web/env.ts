// The only reader of process.env in the web app (CG-SEC-05 · design D11). Each variable is read by
// its literal name, so Next.js can inline NEXT_PUBLIC_API_BASE into browser code once a client
// component needs it. Validation runs on first use, not at import: `next build` loads every route
// module and must pass without the runtime environment.
import { z } from 'zod';

// Built on first use, inside a function: a module-level `z.object(…)` keeps Zod in the browser bundle of every client
// component that imports a constant from this file (the public site's first load — add-public-website-pages
// FE-PERF-01), because the bundler cannot tell the call is free of side effects.
function buildWebEnvSchema() {
  const httpUrl = z.url({ protocol: /^https?$/, abort: true });

  // Scheme + host (+ port) only — `https://point.test`, never a path or a trailing slash.
  // `abort: true` skips this refinement when z.url() has failed, so a variable gets one message;
  // URL.canParse keeps the refinement from throwing on its own.
  const origin = httpUrl.refine((value) => URL.canParse(value) && new URL(value).origin === value, {
    message: 'must be an origin such as https://point.test (no path, no trailing slash)',
  });

  return z
    .object({
      SITE_ORIGIN: origin,
      APP_ORIGIN: origin,
      APP_VERSION: z.string().default('0.0.0-dev'),
      // ADR-009 action item 3: the browser calls the API on its own origin (`/api/v1`).
      NEXT_PUBLIC_API_BASE: z
        .string()
        .regex(/^\/(?!\/)/, 'must be a same-origin path such as /api/v1'),
      // Server-side calls go over the Docker network (`http://api:3001/api/v1`).
      API_INTERNAL_BASE: httpUrl,
      // ADR-009 · ADR-006: the key the server side sends the public API (lifts its per-address limit), and the
      // web hook's own key (add-public-website-pages). Never `INTERNAL_OPS_KEY`: the web container does not hold it.
      INTERNAL_SSR_KEY: z.string().min(16, 'must be at least 16 characters'),
      INTERNAL_REVALIDATE_KEY: z.string().min(16, 'must be at least 16 characters'),
      // add-staging-deploy design D10: error reporting, read at run time so one image serves every
      // environment; off without a DSN.
      APP_ENV: z.enum(['development', 'test', 'staging', 'production']),
      SENTRY_DSN_WEB: httpUrl.optional(),
      // add-public-booking-modal design D3 · CG-SEC-05: the public key of the booking form's bot check, read at run time.
      TURNSTILE_SITE_KEY: z.string().min(1),
    })
    .refine((env) => env.INTERNAL_REVALIDATE_KEY !== env.INTERNAL_SSR_KEY, {
      message: 'must differ from INTERNAL_SSR_KEY',
      path: ['INTERNAL_REVALIDATE_KEY'],
    });
}

export type WebEnv = z.infer<ReturnType<typeof buildWebEnvSchema>>;
export type RawWebEnv = Readonly<Record<keyof WebEnv, string | undefined>>;

/** Validates a raw environment; throws one error that names every missing or malformed variable. */
export function parseWebEnv(raw: RawWebEnv): WebEnv {
  // An empty value (`APP_VERSION=` in an env file) counts as not set.
  const cleaned: Record<string, string | undefined> = Object.fromEntries(
    Object.entries(raw).map(([name, value]) => [name, value === '' ? undefined : value]),
  );
  const result = buildWebEnvSchema().safeParse(cleaned);
  if (result.success) return result.data;
  // Values are never printed — later variables hold secrets (CG-OBS-03).
  const problems = result.error.issues.map((issue) => {
    const name = String(issue.path[0]);
    return cleaned[name] === undefined ? `${name} is required` : `${name} ${issue.message}`;
  });
  throw new Error(`Invalid web app environment: ${problems.join('; ')}`);
}

let cached: WebEnv | undefined;

/** The validated environment, read once on first use. */
export function getEnv(): WebEnv {
  cached ??= parseWebEnv({
    SITE_ORIGIN: process.env.SITE_ORIGIN,
    APP_ORIGIN: process.env.APP_ORIGIN,
    APP_VERSION: process.env.APP_VERSION,
    NEXT_PUBLIC_API_BASE: process.env.NEXT_PUBLIC_API_BASE,
    API_INTERNAL_BASE: process.env.API_INTERNAL_BASE,
    INTERNAL_SSR_KEY: process.env.INTERNAL_SSR_KEY,
    INTERNAL_REVALIDATE_KEY: process.env.INTERNAL_REVALIDATE_KEY,
    APP_ENV: process.env.APP_ENV,
    SENTRY_DSN_WEB: process.env.SENTRY_DSN_WEB,
    TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
  });
  return cached;
}

/**
 * The API base the browser calls: same origin, `/api/v1` (ADR-009 action item 3). Next.js inlines
 * NEXT_PUBLIC_API_BASE into browser code; unset (tests, a fresh checkout) it is `/api/v1`.
 */
export const PUBLIC_API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '/api/v1';

/**
 * The staff tree's `--background` as hex (add-pwa-install design D2): next.config.ts reads it from
 * packages/ui/tokens.css when Next.js builds and inlines it, so the standalone image needs no file at run
 * time; the Vitest config sets it the same way for the tests.
 */
export const PWA_BACKGROUND = process.env.POINT_PWA_BACKGROUND;
