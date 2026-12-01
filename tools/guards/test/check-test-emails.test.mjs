import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const guard = resolve(dirname(fileURLToPath(import.meta.url)), '../check-test-emails.mjs');
const roots = [];

/** A temporary repository tree: { path: contents }. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-test-emails-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function run(root) {
  const result = spawnSync(process.execPath, [guard, `--root=${root}`], { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const SIGN_IN = 'apps/api/test/sign-in.int.test.ts';

// Spec: platform-runtime, "Fixtures and tests use only .test and example.com e-mail addresses".
describe('tools/guards/check-test-emails.mjs (CG-SEC-11)', () => {
  it('fails on a real-looking address with the message', () => {
    const lines = Array.from({ length: 13 }, () => '');
    lines.push('await signIn("someone@gmail.com");');
    const { status, output } = run(tree({ [SIGN_IN]: lines.join('\n') }));
    expect(status).toBe(1);
    expect(output).toContain(
      `check-test-emails: ${SIGN_IN}:14 — e-mail address "someone@gmail.com" is not a fixture address; use an invented one at point.test, for example aung@point.test (CG-SEC-11)`,
    );
  });

  it('passes the fixture addresses in any letter case', () => {
    const text = [
      'signIn("aung@point.test");',
      'signIn("Hnin@Point.Test");',
      'signIn("barber.one@example.com");',
      'signIn("  Barber.One@Example.COM ");',
    ].join('\n');
    const { status, output } = run(tree({ [SIGN_IN]: text }));
    expect(status).toBe(0);
    expect(output).toContain('ok');
  });

  it('fails on a look-alike domain', () => {
    const lines = Array.from({ length: 5 }, () => '');
    lines.push('const user = "kyawzin@point.test.example.org";');
    const { status, output } = run(tree({ 'e2e/staff-login.spec.ts': lines.join('\n') }));
    expect(status).toBe(1);
    expect(output).toContain('e2e/staff-login.spec.ts:6');
  });

  it('fails on a fixtures folder file', () => {
    expect(run(tree({ 'packages/shared/fixtures/a.json': '{"mail":"a@b.org"}\n' })).status).toBe(1);
  });

  it('passes a DSN, db/source and a production file', () => {
    const { status } = run(
      tree({
        'apps/web/env.test.ts': "SENTRY_DSN_WEB: 'https://public@o0.ingest.sentry.io/2',\n",
        'db/source/part3-customers-booking-v3-test.sql': "'aung@x.com'\n",
        'apps/api/src/modules/platform/mail/mail.service.ts': 'from: "noreply@mail.example.org"\n',
      }),
    );
    expect(status).toBe(0);
  });
});
