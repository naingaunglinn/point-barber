import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

// add-staging-deploy task 5.2 — the screens run under the policy without a violation (design D8): Zod in the
// browser never probes for eval. add-public-website-pages FE-PERF-01: the module is loaded by the staff client root,
// not by every page, so the public site's first load has no Zod; the booking flow (a chunk of the public site, loaded at
// idle) imports it first, because Zod 4.6 probes for eval when a schema is built.
const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('lib/zod-jitless.ts', () => {
  it('switches Zod to jitless mode', async () => {
    await import('./zod-jitless');
    expect(z.config().jitless).toBe(true);
  });

  it('is the first import of the staff client root', () => {
    const providers = readFileSync(resolve(WEB, 'app/staff/providers.tsx'), 'utf8');
    const imports = providers.split('\n').filter((line) => line.startsWith('import '));
    expect(imports[0]).toBe("import '../../lib/zod-jitless';");
  });

  it('is the first import of the booking flow, the chunk that builds Zod schemas on the public site', () => {
    const flow = readFileSync(resolve(WEB, 'components/site/booking/BookingFlow.tsx'), 'utf8');
    const imports = flow.split('\n').filter((line) => line.startsWith('import '));
    expect(imports[0]).toBe("import '../../../lib/zod-jitless';");
  });

  it('is declared a side effect of the app, so the bundler keeps its bare import', () => {
    const manifest = readFileSync(resolve(WEB, 'package.json'), 'utf8');
    expect(manifest).toContain('"./lib/zod-jitless.ts"');
  });

  it('there is no instrumentation-client file, which would load Zod on every page of both trees', () => {
    expect(existsSync(resolve(WEB, 'instrumentation-client.ts'))).toBe(false);
  });
});
