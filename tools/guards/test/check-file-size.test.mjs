import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const guard = resolve(dirname(fileURLToPath(import.meta.url)), '../check-file-size.mjs');
const roots = [];
const LIMIT = 1_048_576;
const ALLOWLIST = 'tools/guards/file-size-allowlist.json';

/** A temporary tree: { path: contents | byte count }. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-file-size-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof content === 'number' ? Buffer.alloc(content) : content);
  }
  return root;
}

function run(root) {
  const result = spawnSync(process.execPath, [guard, `--root=${root}`], { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function git(root, ...args) {
  const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  expect(result.status).toBe(0);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

// Spec: platform-runtime, "A file above 1 MB needs an allowlist entry" (row 77).
describe('tools/guards/check-file-size.mjs (CG-SEC-11)', () => {
  it('passes 1,048,576 bytes and fails 1,048,577', () => {
    const { status, output } = run(
      tree({ 'docs/exports/prices.csv': LIMIT, 'docs/exports/staff.csv': LIMIT + 1 }),
    );
    expect(status).toBe(1);
    expect(output).toContain(
      'check-file-size: docs/exports/staff.csv — 1,048,577 bytes is above the 1 MB limit (1,048,576 bytes) and is not a font, a design-reference image or a db/source/ file; add it to tools/guards/file-size-allowlist.json with the PR number and a reason (CG-SEC-11)',
    );
    expect(output).not.toContain('prices.csv');
  });

  it('passes a gitignored file and fails the same file once force-added', () => {
    const wasm = 'apps/web/public/vendor/zxing-wasm@3.1.3/zxing_reader.wasm';
    const root = tree({ '.gitignore': 'apps/web/public/vendor/\n', [wasm]: 2_000_000 });
    git(root, 'init', '-q');
    git(root, 'add', '.gitignore');
    expect(run(root).status).toBe(0);
    git(root, 'add', '-f', wasm);
    const { status, output } = run(root);
    expect(status).toBe(1);
    expect(output).toContain(wasm);
  });

  it('passes a font, a design reference and a db/source file', () => {
    const { status } = run(
      tree({
        'packages/ui/fonts/pyidaungsu-regular.woff2': 2_000_000,
        'design-reference/admin-panel/dashboard.png': 2_000_000,
        'db/source/_generated-tables-part1-8.sql': 2_000_000,
      }),
    );
    expect(status).toBe(0);
  });

  it('lets a complete allowlist entry pass', () => {
    const entry = { path: 'docs/exports/staff.csv', pr: 142, reason: 'fixture export' };
    const { status } = run(
      tree({ 'docs/exports/staff.csv': LIMIT + 1, [ALLOWLIST]: JSON.stringify([entry]) }),
    );
    expect(status).toBe(0);
  });

  it('fails an incomplete entry and still reports the size', () => {
    const entry = { path: 'docs/exports/staff.csv', reason: 'fixture export' };
    const { status, output } = run(
      tree({ 'docs/exports/staff.csv': LIMIT + 1, [ALLOWLIST]: JSON.stringify([entry]) }),
    );
    expect(status).toBe(1);
    expect(output).toContain(
      `check-file-size: ${ALLOWLIST} — allowlist entry "docs/exports/staff.csv" has no PR number or no reason; name both (CG-SEC-11)`,
    );
    expect(output).toContain('docs/exports/staff.csv — 1,048,577 bytes');
  });

  it('fails an allowlist that is not an array', () => {
    const { status, output } = run(tree({ [ALLOWLIST]: '{}' }));
    expect(status).toBe(1);
    expect(output).toContain(
      `${ALLOWLIST} is not a JSON array of { path, pr, reason } (CG-SEC-11)`,
    );
  });

  it('the real tree passes', () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
    expect(run(root).status).toBe(0);
  });
});
