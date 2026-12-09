// add-ci-checks tasks 12.2 and 12.4 — job `pr-checks`: the size, the seven sections, the security tick,
// the dependency note and the guard-rail line. Every git call runs in a directory made under os.tmpdir(),
// with the environment of this process minus every GIT_* variable and `cwd` set on each call (CG-TEST-09, the lesson of #72).
// Runs under `node --test` and under the root Vitest project alike; the comment call is replaced by a stub (no network).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GUARD_RAIL_PATHS, MARKER, SECURITY_PATHS, runChecks } from '../pr-checks.mjs';

const runner = process.env.VITEST ? await import('vitest') : await import('node:test');
const { describe, it } = runner;
const after = runner.after ?? runner.afterAll;

const script = fileURLToPath(new URL('../pr-checks.mjs', import.meta.url));
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);
const dirs = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, env: cleanEnv, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

/** `{ path: text | n }` — a number n stands for a file of n lines. */
function write(dir, files) {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (content === null) fs.rmSync(target);
    else fs.writeFileSync(target, typeof content === 'number' ? 'x\n'.repeat(content) : content);
    git(dir, 'add', '--', file);
  }
}

/** A temporary repository with `base` committed on main and `change` committed on branch pr. */
function pullRequest(change, base = { 'README.md': 'hello\n' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-checks-'));
  dirs.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  assert.ok(
    path.resolve(git(dir, 'rev-parse', '--absolute-git-dir')).startsWith(path.resolve(dir)),
  );
  git(dir, 'config', 'user.name', 'Hook Test');
  git(dir, 'config', 'user.email', 'hook@point.test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  write(dir, base);
  git(dir, 'commit', '-q', '-m', 'base');
  const baseSha = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'pr');
  write(dir, change);
  git(dir, 'commit', '-q', '-m', 'change');
  return { dir, base: baseSha, head: git(dir, 'rev-parse', 'HEAD') };
}

const FULL = [
  '## Change',
  'Spec: x · Tasks done: 1.1',
  '## Implements',
  'Rules: CG-GIT-03',
  '## What changed and why',
  'A check.',
  '## Test evidence',
  '- [x] unit',
  '## Screenshots (UI changes) — fixture data only',
  'n/a — no screen changes',
  '## Database',
  'n/a — no migration',
  '## Passes',
  '- [x] "What can we remove?" (CG-REVIEW-03)',
  '- [ ] Security pass — required for money / permission / auth / migration changes (CG-REVIEW-04)',
].join('\n');

/** The stub of the comment call: `comments` is what GitHub already holds; `calls` records what the script asked. */
function stubApi(comments = []) {
  const calls = [];
  const ghApi = async (method, endpoint, body) => {
    calls.push({ method, endpoint, body });
    return method === 'GET' ? comments : null;
  };
  return { ghApi, calls };
}

async function check(pr, { body = FULL, comments = [] } = {}) {
  const { ghApi, calls } = stubApi(comments);
  const log = () => {};
  const result = await runChecks({
    cwd: pr.dir,
    base: pr.base,
    head: pr.head,
    body,
    number: 7,
    repo: 'o/r',
    ghApi,
    log,
  });
  return { ...result, calls, writes: calls.filter((c) => c.method !== 'GET') };
}

describe('add-ci-checks · platform-runtime · A pull request over 800 counted lines gets a size comment', () => {
  it('Scenario: 850 counted lines comment and pass', async () => {
    const pr = pullRequest({ 'apps/api/a.ts': 850, 'pnpm-lock.yaml': 150 });
    const r = await check(pr);
    assert.equal(r.total, 850);
    assert.deepEqual(r.problems, []);
    assert.equal(r.writes.length, 1);
    assert.equal(r.writes[0].method, 'POST');
    assert.equal(r.writes[0].endpoint, 'repos/o/r/issues/7/comments');
    assert.ok(r.writes[0].body.body.startsWith(MARKER));
    assert.ok(
      r.writes[0].body.body.includes(
        'This pull request has 850 counted lines (comment above 800, failure above 1,500; CG-GIT-03).',
      ),
    );
  });

  it('names the three largest counted files, largest first, and not the lockfile', async () => {
    const pr = pullRequest({
      'a.ts': 300,
      'b.ts': 200,
      'c.ts': 400,
      'd.ts': 10,
      'pnpm-lock.yaml': 900,
    });
    const text = (await check(pr)).writes[0].body.body;
    const order = ['c.ts', 'a.ts', 'b.ts'].map((f) => text.indexOf(`\`${f}\``));
    assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], text);
    assert.ok(!text.includes('d.ts') && !text.includes('pnpm-lock.yaml'));
  });

  it('a later push updates the comment, never adds a second', async () => {
    const pr = pullRequest({ 'a.ts': 850 });
    const r = await check(pr, {
      comments: [
        { id: 41, body: `${MARKER}\nold` },
        { id: 5, body: 'other' },
      ],
    });
    assert.deepEqual(
      r.writes.map((c) => [c.method, c.endpoint]),
      [['PATCH', 'repos/o/r/issues/comments/41']],
    );
  });

  it('Scenario: Exactly 800 posts nothing and removes the earlier comment', async () => {
    const pr = pullRequest({ 'a.ts': 800 });
    const r = await check(pr, { comments: [{ id: 41, body: `${MARKER}\nold` }] });
    assert.deepEqual(r.problems, []);
    assert.deepEqual(
      r.writes.map((c) => [c.method, c.endpoint]),
      [['DELETE', 'repos/o/r/issues/comments/41']],
    );
    assert.equal((await check(pr)).writes.length, 0);
  });

  it('a comment that cannot be written is a warning, not a failure', async () => {
    const pr = pullRequest({ 'a.ts': 850 });
    const lines = [];
    const ghApi = async () => {
      throw new Error('HTTP 403');
    };
    const r = await runChecks({
      cwd: pr.dir,
      base: pr.base,
      head: pr.head,
      body: FULL,
      number: 7,
      repo: 'o/r',
      ghApi,
      log: (l) => lines.push(l),
    });
    assert.deepEqual(r.problems, []);
    assert.ok(lines.some((l) => l.startsWith('::warning::') && l.includes('403')));
  });
});

describe('add-ci-checks · platform-runtime · A pull request over 1,500 counted lines fails', () => {
  it('Scenario: 1,550 counted lines fail, and the comment is posted too', async () => {
    const pr = pullRequest({ 'a.ts': 1520, 'a.test.ts': 30 });
    const r = await check(pr);
    assert.deepEqual(r.problems, [
      'pr-size: 1,550 counted lines > 1,500; cut the change at a task-group boundary (CG-GIT-03)',
    ]);
    assert.equal(r.writes.length, 1);
  });

  it('Scenario: 1,500 passes with the comment', async () => {
    const r = await check(pullRequest({ 'a.ts': 1500 }));
    assert.deepEqual(r.problems, []);
    assert.equal(r.writes.length, 1);
  });

  it('counts added plus deleted lines and a binary file as 0', async () => {
    const pr = pullRequest(
      { 'a.ts': 'new\n'.repeat(10), 'old.ts': null, 'img.bin': '\0\0\0\0' },
      { 'README.md': 'x\n', 'old.ts': 'y\n'.repeat(5) },
    );
    assert.equal((await check(pr)).total, 15);
  });
});

describe('add-ci-checks · platform-runtime · Generated files, lockfiles, migrations baseline, copies, language files and fixtures are not counted', () => {
  it('leaves out each entry of the list', async () => {
    const pr = pullRequest({
      'apps/api/src/generated/client.ts': 100,
      'packages/shared/src/permissions/permissions.generated.ts': 100,
      'pnpm-lock.yaml': 100,
      'db/migrations/20260101_baseline/up.sql': 100,
      'db/source/schema.dbml': 100,
      'packages/i18n/messages/my.json': 100,
      'tools/eslint/fixtures/typescript/enum.ts': 100,
      'src/real.ts': 20,
    });
    assert.equal((await check(pr)).total, 20);
  });

  it('leaves out the generated files of the Android project and a Cargo.lock, and counts the sources', async () => {
    const pr = pullRequest({
      'apps/android/android/gradlew': 100,
      'apps/android/android/gradlew.bat': 100,
      'apps/android/android/gradle/wrapper/gradle-wrapper.properties': 100,
      'apps/android/android/app/src/main/res/mipmap-hdpi/ic_launcher.xml': 100,
      'apps/android/android/app/src/main/res/drawable/ic_launcher_background.xml': 100,
      'apps/android/android/.gitignore': 100,
      'apps/windows/src-tauri/Cargo.lock': 100,
      'apps/android/android/app/src/main/java/com/point/barbershop/MainActivity.kt': 30,
      'apps/android/android/app/src/main/res/values/strings.xml': 10,
    });
    assert.equal((await check(pr)).total, 40);
  });

  it('Scenario: A test file is counted', async () => {
    const pr = pullRequest({
      'tools/ci/test/pr-checks.test.mjs': 300,
      'tools/eslint/fixtures/typescript/enum.ts': 40,
    });
    assert.equal((await check(pr)).total, 300);
  });
});

describe('add-ci-checks · platform-runtime · The pull request description has the seven sections', () => {
  const pr = pullRequest({ 'a.ts': 1 });
  it('Scenario: A missing section fails', async () => {
    const body = FULL.replace('## Database\nn/a — no migration\n', '');
    assert.deepEqual((await check(pr, { body })).problems, [
      'pr-sections: missing or empty "## Database" (CG-GIT-04)',
    ]);
  });

  it('an empty body fails, a CRLF description and an HTML comment are read like plain text', async () => {
    const empty = FULL.replace('A check.', '<!-- fill me -->');
    assert.deepEqual((await check(pr, { body: empty })).problems, [
      'pr-sections: missing or empty "## What changed and why" (CG-GIT-04)',
    ]);
    assert.deepEqual((await check(pr, { body: FULL.replace(/\n/g, '\r\n') })).problems, []);
  });

  it('Scenario: An n/a section passes', async () => {
    assert.deepEqual((await check(pr)).problems, []);
  });

  it('"## Passes" with only its unticked template lines is empty; an empty description fails all seven', async () => {
    const body = FULL.replace('- [x] "What can we remove', '- [ ] "What can we remove');
    assert.deepEqual((await check(pr, { body })).problems, [
      'pr-sections: missing or empty "## Passes" (CG-GIT-04)',
    ]);
    assert.equal((await check(pr, { body: '' })).problems.length, 7);
  });
});

describe('add-ci-checks · platform-runtime · A money, permission, auth or migration change needs the security-pass tick', () => {
  it('Scenario: A sales change with the box unticked fails', async () => {
    const file = 'apps/api/src/modules/sales/finish/sales-finish.ts';
    const r = await check(pullRequest({ [file]: 3 }));
    assert.deepEqual(r.problems, [
      `pr-security: ${file} changed; tick "Security pass" (CG-REVIEW-04)`,
    ]);
    const ticked = FULL.replace('- [ ] Security pass', '- [x] Security pass');
    assert.deepEqual((await check(pullRequest({ [file]: 3 }), { body: ticked })).problems, []);
  });

  it('Scenario: A change outside those paths does not need it', async () => {
    const r = await check(pullRequest({ 'apps/web/app/site/page.tsx': 3 }));
    assert.deepEqual(r.problems, []);
    const branches = await check(pullRequest({ 'apps/api/src/modules/people/branches/a.ts': 3 }));
    assert.deepEqual(branches.problems, []);
  });

  const samples = {
    'apps/api/src/modules/sales/a.ts': 'sales',
    'apps/api/src/modules/cash-closing/a.ts': 'cash-closing',
    'apps/api/src/modules/finance/a.ts': 'finance',
    'apps/api/src/modules/commission/a.ts': 'commission',
    'apps/api/src/modules/payroll/a.ts': 'payroll',
    'apps/api/src/modules/inventory/a.ts': 'inventory',
    'apps/api/src/modules/auth/a.ts': 'auth',
    'apps/api/src/common/access/a.ts': 'access',
    'apps/api/src/modules/people/access/a.ts': 'people access',
    'apps/api/src/modules/people/roles/a.ts': 'people roles',
    'apps/api/src/modules/people/catalogue/a.ts': 'people catalogue',
    'packages/shared/src/permissions/a.ts': 'shared permissions',
    'apps/api/src/modules/visits/visits.guard.ts': 'guard',
    'apps/api/src/modules/payroll/runs/payroll-run-guard.ts': 'dash guard',
    'packages/shared/definitions/permissions.json': 'permissions',
    'db/migrations/20260301_add_x/up.sql': 'migration',
  };
  it('has one sample per entry of the path list', () => {
    assert.equal(Object.keys(samples).length, SECURITY_PATHS.length);
  });
  for (const file of Object.keys(samples)) {
    it(`asks for the tick when ${file} changes`, async () => {
      const r = await check(pullRequest({ [file]: 1 }));
      assert.equal(r.problems.length, 1, file);
      assert.ok(r.problems[0].startsWith(`pr-security: ${file} changed`));
    });
  }
});

describe('add-ci-checks · platform-runtime · A change to package.json needs the dependency note', () => {
  const base = {
    'README.md': 'x\n',
    'package.json': JSON.stringify({
      name: 'r',
      scripts: { a: 'a' },
      devDependencies: { vitest: '1.0.0' },
    }),
  };
  const line =
    'pr-dependency: package.json changed; add a "Dependency:" note — what it is for, why not existing code, licence, size (CG-DEP-01)';

  it('Scenario: A new dev dependency without a note fails', async () => {
    const next = {
      name: 'r',
      scripts: { a: 'a' },
      devDependencies: { vitest: '1.0.0', knip: '5.100.0' },
    };
    const pr = pullRequest({ 'package.json': JSON.stringify(next) }, base);
    assert.deepEqual((await check(pr)).problems, [line]);
    const noted = `${FULL}\nDependency: knip — dead code; no existing tool; MIT; 2 MB`;
    assert.deepEqual((await check(pr, { body: noted })).problems, []);
    assert.deepEqual((await check(pr, { body: `${FULL}\nDependency:` })).problems, [line]);
  });

  it('Scenario: A script-only change needs no note', async () => {
    const next = {
      name: 'r',
      version: '2',
      scripts: { a: 'b' },
      devDependencies: { vitest: '1.0.0' },
    };
    const pr = pullRequest({ 'package.json': JSON.stringify(next) }, base);
    assert.deepEqual((await check(pr)).problems, []);
  });

  it('reads a nested package.json and an override', async () => {
    const pr = pullRequest(
      { 'apps/api/package.json': JSON.stringify({ overrides: { a: '1' } }) },
      base,
    );
    assert.deepEqual((await check(pr)).problems, [
      line.replace('package.json changed', 'apps/api/package.json changed'),
    ]);
  });

  it('counts a pnpm-workspace.yaml override or catalog change', async () => {
    const yaml = (v) => `packages:\n  - apps/*\noverrides:\n  a: ${v}\n`;
    const pr = pullRequest(
      { 'pnpm-workspace.yaml': yaml('2') },
      { 'pnpm-workspace.yaml': yaml('1') },
    );
    assert.deepEqual((await check(pr)).problems, [
      line.replace('package.json', 'pnpm-workspace.yaml'),
    ]);
    const same = pullRequest(
      { 'pnpm-workspace.yaml': `${yaml('1')}# c\n` },
      { 'pnpm-workspace.yaml': yaml('1') },
    );
    assert.deepEqual((await check(same)).problems, []);
  });
});

describe('add-ci-checks · platform-runtime · A guard-rail file changed without a named task fails', () => {
  const samples = {
    'tools/guards/check-x.mjs': 1,
    'tools/eslint/rules/x.mjs': 1,
    'tools/eslint-plugin-point/rules/no-raw-status.mjs': 1,
    'tools/ci/pr-checks.mjs': 1,
    'eslint.config.mjs': 1,
    '.github/workflows/ci.yml': 1,
    'knip.json': 1,
    'apps/api/vitest.config.mts': 1,
    'tools/ci/coverage-floors.json': 1,
    'tools/ci/allow.json': 1,
  };
  const line = (file) =>
    `pr-guard-rails: ${file} changed but no "Guard rails:" line names a task (CG-AI-06)`;

  it('has one sample per entry of the path list', () => {
    assert.equal(Object.keys(samples).length, GUARD_RAIL_PATHS.length);
  });
  for (const file of Object.keys(samples)) {
    it(`fails for ${file} and passes with a named task`, async () => {
      const pr = pullRequest({ [file]: 1 });
      assert.deepEqual((await check(pr)).problems, [line(file)]);
      for (const named of ['Guard rails: 2.2, 2.3', 'Guard rails: 3.1–3.4']) {
        assert.deepEqual((await check(pr, { body: `${FULL}\n${named}` })).problems, [], named);
      }
    });
  }

  it('Scenario: A changed limit without a task fails; a line with no id does not name a task', async () => {
    const pr = pullRequest(
      { 'tools/ci/coverage-floors.json': '{"floor":90}\n' },
      { 'tools/ci/coverage-floors.json': '{"floor":95}\n' },
    );
    assert.deepEqual((await check(pr)).problems, [line('tools/ci/coverage-floors.json')]);
    assert.equal((await check(pr, { body: `${FULL}\nGuard rails: none` })).problems.length, 1);
  });

  it('a fixture of tools/eslint or of tools/eslint-plugin-point is excepted', async () => {
    for (const file of [
      'tools/eslint/fixtures/typescript/enum.ts',
      'tools/eslint-plugin-point/fixtures/no-raw-status/bad.ts',
    ]) {
      const pr = pullRequest({ [file]: 4 });
      assert.deepEqual((await check(pr)).problems, [], file);
    }
  });

  it('every file under .github/ is a guard rail: the setup action and the PR template too', async () => {
    for (const file of ['.github/actions/setup/action.yml', '.github/pull_request_template.md']) {
      const pr = pullRequest({ [file]: 1 });
      assert.deepEqual((await check(pr)).problems, [line(file)], file);
    }
  });
});

describe('add-ci-checks · platform-runtime · the script as the job runs it', () => {
  it('reads its input from the environment and exits 1 with the quoted line; --dry-run posts nothing', () => {
    const pr = pullRequest({ 'a.ts': 1550 });
    const env = {
      ...cleanEnv,
      PR_BASE: pr.base,
      PR_HEAD: pr.head,
      PR_BODY: FULL,
      PR_NUMBER: '7',
      GITHUB_REPOSITORY: 'o/r',
    };
    const r = spawnSync(process.execPath, [script, '--dry-run'], {
      cwd: pr.dir,
      env,
      encoding: 'utf8',
    });
    assert.equal(r.status, 1, r.stderr);
    assert.ok(
      r.stderr.includes(
        'pr-size: 1,550 counted lines > 1,500; cut the change at a task-group boundary (CG-GIT-03)',
      ),
    );
    assert.ok(r.stdout.includes('dry run'));
  });
});
