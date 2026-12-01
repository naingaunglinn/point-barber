import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const guard = resolve(dirname(fileURLToPath(import.meta.url)), '../check-todo-issue.mjs');
const roots = [];

/** A temporary repository tree: { path: contents }. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-todo-issue-'));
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

const SUM = 'packages/shared/src/money/sum.ts';

// Spec: platform-runtime, "TODO and FIXME carry an issue number" (row 77 · CG-DOC-03).
describe('tools/guards/check-todo-issue.mjs (CG-DOC-03)', () => {
  it('fails on a marker without an issue, with the message', () => {
    const lines = Array.from({ length: 7 }, () => '');
    lines.push('// TODO tidy');
    const { status, output } = run(tree({ [SUM]: lines.join('\n') }));
    expect(status).toBe(1);
    expect(output).toContain(
      `check-todo-issue: ${SUM}:8 — TODO/FIXME without an issue number; write "TODO #<issue> …" (CG-DOC-03)`,
    );
  });

  it('passes the forms with an issue number', () => {
    const text = ['// TODO #42 tidy', '// FIXME(#43): rounding', '/* TODO: #44 */'].join('\n');
    const { status, output } = run(tree({ [SUM]: text }));
    expect(status).toBe(0);
    expect(output).toContain('ok');
  });

  it('fails on a block comment; passes a string and a markdown file', () => {
    const text = ['', '', '/* FIXME retry */', 'const label = "TODO";', ''].join('\n');
    const { status, output } = run(
      tree({ 'apps/web/lib/a.ts': text, 'docs/engineering/notes.md': 'TODO decide\n' }),
    );
    expect(status).toBe(1);
    expect(output).toContain('apps/web/lib/a.ts:3');
    expect(output).not.toContain('a.ts:4');
    expect(output).not.toContain('notes.md');
  });

  it('reads # in yaml and shell and -- in sql, not a quoted marker', () => {
    expect(run(tree({ 'infra/a.yml': 'key: 1 # TODO later\n' })).status).toBe(1);
    expect(run(tree({ 'infra/a.sh': '# FIXME later\n' })).status).toBe(1);
    expect(run(tree({ 'db/a.sql': 'select 1; -- TODO later\n' })).status).toBe(1);
    expect(run(tree({ 'db/a.sql': "select 'TODO';\n" })).status).toBe(0);
    expect(run(tree({ 'infra/a.yml': 'key: "# TODO"\n' })).status).toBe(0);
  });
});
