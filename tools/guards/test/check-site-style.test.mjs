import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const guard = resolve(dirname(fileURLToPath(import.meta.url)), '../check-site-style.mjs');
const roots = [];

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-site-style-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function run(root) {
  const args = root === undefined ? [guard] : [guard, `--root=${root}`];
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const COMPONENT = 'apps/web/components/site/X.tsx';
const ROUTE = 'apps/web/app/site/[locale]/page.tsx';

// add-public-website-pages task 8.4 — spec "The site uses only the website tokens and fonts, and the decoration colour
// only where it is legible" (FE-VIS-01 · FE-VIS-01a · FE-VIS-01b): scenario "No raw colour", and `--decoration` only
// through the line, icon and large-heading utilities.
describe('tools/guards/check-site-style.mjs (FE-VIS-01 · FE-VIS-01b)', () => {
  it('passes on the real repository', () => {
    expect(run().status).toBe(0);
  });

  it.each([
    ['hex colour', "export const c = { color: '#DC5F00' };\n"],
    ['colour function', "export const c = 'rgb(220 95 0)';\n"],
    ['Tailwind palette class', "export const c = 'p-2 bg-orange-500';\n"],
    ['Tailwind palette class', "export const c = 'text-white';\n"],
    ['--decoration', "export const c = { color: 'var(--decoration)' };\n"],
    ['--decoration', "export const c = 'text-[var(--decoration)]';\n"],
  ])(
    'Scenario: No raw colour — fails on %s in a site component and a site route',
    (problem, code) => {
      for (const path of [COMPONENT, ROUTE]) {
        const { status, output } = run(tree({ [path]: `// x\n${code}` }));
        expect(status).toBe(1);
        expect(output).toContain(`${path}:2`);
        expect(output).toContain(problem);
      }
    },
  );

  it('allows deco-line and deco-icon anywhere and deco-heading only on a large size', () => {
    const code = [
      "export const a = 'deco-line block h-1 w-12';",
      "export const b = 'deco-icon size-8';",
      "export const c = 'deco-heading font-display text-2xl';",
      "export const d = 'deco-heading text-xl font-bold';",
      "export const e = 'deco-heading text-lg md:text-4xl';",
    ].join('\n');
    expect(run(tree({ [COMPONENT]: code })).status).toBe(0);
  });

  it.each([
    "export const c = 'deco-heading text-base';",
    "export const c = 'deco-heading text-xl';",
    "export const c = 'deco-heading text-lg font-bold';",
    "export const c = 'deco-heading';",
  ])('fails on deco-heading without a large size: %s', (code) => {
    const { status, output } = run(tree({ [COMPONENT]: code }));
    expect(status).toBe(1);
    expect(output).toContain('deco-heading without a large type size');
  });

  it('ignores comments, anchors such as #branches, tests and files outside the site', () => {
    const root = tree({
      [COMPONENT]:
        "// bg-red-500 and #DC5F00 and --decoration\nexport const href = '#branches';\nexport const c = 'bg-card text-foreground border-border';\n",
      'apps/web/components/site/X.test.tsx': "expect(c).toContain('bg-red-500');\n",
      'apps/web/components/staff/Y.tsx': "export const c = 'bg-red-500';\n",
    });
    expect(run(root).status).toBe(0);
  });
});
