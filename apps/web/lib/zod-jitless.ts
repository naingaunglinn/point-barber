import { z } from 'zod';

// Zod 4 compiles object parsers with `new Function` when it may; its first parse probes that with `Function("")`,
// which the content-security policy blocks (no 'unsafe-eval' — add-staging-deploy design D8) and reports as a
// violation even though Zod then falls back. Jitless mode skips the probe; the parsers work the same.
//
// Only the staff tree parses with Zod in the browser, so its client root (`app/staff/providers.tsx`) imports this
// module first. It used to run from `instrumentation-client.ts`, which every page of both trees loads — and that put
// Zod (about 89 KB gzip) into the first-load JavaScript of the public site, which never parses with it in the
// browser (add-public-website-pages FE-PERF-01).
z.config({ jitless: true });
