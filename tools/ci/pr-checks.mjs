// Job `pr-checks` (add-ci-checks design D9 + D10 · CG-GIT-03 · CG-GIT-04 · CG-REVIEW-04 · CG-DEP-01 · CG-AI-06):
// the size of the pull request, and what its description must say about what it changed.
// Input only through the environment — PR_BASE, PR_HEAD, PR_NUMBER, PR_BODY, GITHUB_REPOSITORY, GH_TOKEN —
// never through the shell text of the workflow. `--dry-run` prints what it would do and posts nothing.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const COMMENT_LIMIT = 800;
export const FAIL_LIMIT = 1500;
export const MARKER = '<!-- point:pr-size -->';

// D9: not counted. Tests ARE counted; `spec-source/**` is added by C5 (task 20.4). The Android project's
// generated files (Gradle wrapper, launcher icons, the template .gitignore) were added with add-android-shell
// (Dev 2's proposal on #421: CG-GIT-03 leaves generated files out); `Cargo.lock` is a lockfile like
// `pnpm-lock.yaml`, for the Tauri project of add-windows-shell.
export const NOT_COUNTED = [
  '**/generated/**',
  '**/*.generated.*',
  'pnpm-lock.yaml',
  'db/migrations/*_baseline/**',
  'db/source/**',
  'packages/i18n/messages/**',
  '**/fixtures/**',
  'apps/android/android/gradlew*',
  'apps/android/android/gradle/wrapper/**',
  'apps/android/android/app/src/main/res/**/ic_launcher*',
  'apps/android/android/.gitignore',
  '**/Cargo.lock',
];

// D10 · the seven headings of the template (CG-GIT-04).
export const SECTIONS = [
  'Change',
  'Implements',
  'What changed and why',
  'Test evidence',
  'Screenshots',
  'Database',
  'Passes',
];

// D10 · CG-REVIEW-04: a money module, a guard, permissions.json, the auth module, or a migration
// (every file under db/migrations/ stands for "a migration of a money table"). The permission-logic
// paths (people access / roles / catalogue, shared permissions, `*-guard.ts`): owner answer, point-sdd
// #40 comment 7506664694.
export const SECURITY_PATHS = [
  ...['sales', 'cash-closing', 'finance', 'commission', 'payroll', 'inventory', 'auth'].map(
    (module) => `apps/api/src/modules/${module}/**`,
  ),
  'apps/api/src/common/access/**',
  ...['access', 'roles', 'catalogue'].map((dir) => `apps/api/src/modules/people/${dir}/**`),
  'packages/shared/src/permissions/**',
  '**/*.guard.ts',
  '**/*-guard.ts',
  'packages/shared/definitions/permissions.json',
  'db/migrations/**',
];

// D10 · CG-AI-06: a file that guards the guards. Adding an entry needs a `Guard rails:` task itself.
export const GUARD_RAIL_PATHS = [
  'tools/guards/**',
  'tools/eslint/**',
  'tools/eslint-plugin-point/**',
  'tools/ci/**',
  'eslint.config.mjs',
  '.github/**',
  'knip.json',
  '**/vitest*.config.*',
  'tools/ci/coverage-floors.json',
  'tools/ci/*.json',
];
export const GUARD_RAIL_EXCEPT = [
  'tools/eslint/fixtures/**',
  'tools/eslint-plugin-point/fixtures/**',
];

const DEPENDENCY_KEYS = ['dependencies', 'devDependencies', 'overrides'];
const matches = (file, globs) => globs.some((glob) => path.posix.matchesGlob(file, glob));

/** `1550` -> `1,550` (the wording of the spec). */
export const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Git run in `cwd`, with no GIT_* variable from a parent hook (CG-TEST-09). */
export function git(cwd, args, { allowFail = false } = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  const r = spawnSync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  }
  return r.stdout;
}

/** Files of the pull request with added + deleted lines (binary = 0), from `git diff --numstat`. */
export function changedFiles(cwd, base, head) {
  const out = git(cwd, ['diff', '--numstat', '--no-renames', '-z', `${base}...${head}`]);
  return out
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const [added, deleted, ...rest] = record.split('\t');
      const lines = added === '-' || deleted === '-' ? 0 : Number(added) + Number(deleted);
      return { file: rest.join('\t'), lines };
    });
}

export function sizeOf(files) {
  const counted = files.filter((f) => !matches(f.file, NOT_COUNTED));
  const total = counted.reduce((sum, f) => sum + f.lines, 0);
  const largest = [...counted].sort((a, b) => b.lines - a.lines).slice(0, 3);
  return { total, largest };
}

export function commentBody(total, largest) {
  const rows = largest.map((f) => `- \`${f.file}\` — ${thousands(f.lines)} lines`);
  return [
    MARKER,
    `This pull request has ${thousands(total)} counted lines (comment above ${COMMENT_LIMIT}, failure above ${thousands(FAIL_LIMIT)}; CG-GIT-03).`,
    '',
    'The three largest counted files:',
    ...rows,
    '',
  ].join('\n');
}

/** Create, update or delete the one marker comment. `ghApi(method, endpoint, body?)` is the only network call. */
export async function syncComment({ ghApi, repo, number, body, log }) {
  const list = await ghApi('GET', `repos/${repo}/issues/${number}/comments`);
  const mine = list.filter((c) => typeof c.body === 'string' && c.body.startsWith(MARKER));
  const [first, ...extra] = mine;
  for (const c of body === null ? mine : extra) {
    await ghApi('DELETE', `repos/${repo}/issues/comments/${c.id}`);
    log(`pr-size: removed the comment ${c.id}`);
  }
  if (body === null) return;
  if (!first) {
    await ghApi('POST', `repos/${repo}/issues/${number}/comments`, { body });
    log('pr-size: comment created');
  } else if (first.body !== body) {
    await ghApi('PATCH', `repos/${repo}/issues/comments/${first.id}`, { body });
    log('pr-size: comment updated');
  }
}

/** The description without HTML comments, line ends as `\n`. */
export function cleanBody(body) {
  return (body ?? '').replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
}

/** Sections of the description: heading line -> body (up to the next `## `), trimmed. */
export function sectionsOf(body) {
  const found = [];
  for (const part of cleanBody(body).split(/^(?=## )/m)) {
    if (part.startsWith('## ')) {
      const [heading, ...rest] = part.split('\n');
      found.push({ heading, text: rest.join('\n').trim() });
    }
  }
  return found;
}

export function sectionProblems(body) {
  const found = sectionsOf(body);
  const problems = [];
  for (const name of SECTIONS) {
    const section = found.find(
      (s) => s.heading.startsWith(`## ${name}`) && !/^\w/.test(s.heading.slice(name.length + 3)),
    );
    // The template's own `- [ ]` lines in "## Passes" are not text.
    const text = section
      ? (name === 'Passes' ? section.text.replace(/^- \[ \].*$/gm, '') : section.text).trim()
      : '';
    if (text === '') problems.push(`pr-sections: missing or empty "## ${name}" (CG-GIT-04)`);
  }
  return problems;
}

export function securityProblems(files, body) {
  const hit = files.find((f) => matches(f, SECURITY_PATHS));
  if (!hit || /^- \[[xX]\] Security pass/m.test(cleanBody(body))) return [];
  return [`pr-security: ${hit} changed; tick "Security pass" (CG-REVIEW-04)`];
}

export function guardRailProblems(files, body) {
  const hit = files.find((f) => matches(f, GUARD_RAIL_PATHS) && !matches(f, GUARD_RAIL_EXCEPT));
  if (!hit) return [];
  const named = cleanBody(body)
    .split('\n')
    .some((line) => line.startsWith('Guard rails: ') && /\d+\.\d+/.test(line));
  return named
    ? []
    : [`pr-guard-rails: ${hit} changed but no "Guard rails:" line names a task (CG-AI-06)`];
}

/** The dependency maps of one package.json text, or of pnpm-workspace.yaml (top-level blocks as text). */
export function dependencyView(file, text) {
  if (text === null) return '';
  if (path.posix.basename(file) === 'pnpm-workspace.yaml') {
    const blocks = text
      .replace(/\r\n?/g, '\n')
      .match(/^(overrides|catalogs?):.*\n(?:[ \t].*\n?|\n)*/gm);
    return (blocks ?? []).join('');
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return text;
  }
  const maps = [
    ...DEPENDENCY_KEYS.map((key) => [key, json[key]]),
    ['pnpm.overrides', json.pnpm?.overrides],
  ];
  return JSON.stringify(maps.map(([key, map]) => [key, Object.entries(map ?? {}).sort()]));
}

export function dependencyProblems(cwd, files, base, head, body) {
  const candidates = files.filter((f) => /(^|\/)(package\.json|pnpm-workspace\.yaml)$/.test(f));
  if (candidates.length === 0) return [];
  const origin = git(cwd, ['merge-base', base, head], { allowFail: true })?.trim() || base;
  const changed = candidates.find(
    (f) =>
      dependencyView(f, git(cwd, ['show', `${origin}:${f}`], { allowFail: true })) !==
      dependencyView(f, git(cwd, ['show', `${head}:${f}`], { allowFail: true })),
  );
  if (!changed) return [];
  const lines = cleanBody(body).split('\n');
  const at = lines.findIndex((line) => line.startsWith('Dependency:'));
  const note =
    at < 0 ? '' : lines[at].slice('Dependency:'.length).trim() || (lines[at + 1] ?? '').trim();
  if (note !== '' && !note.startsWith('## ')) return [];
  return [
    `pr-dependency: ${changed} changed; add a "Dependency:" note — what it is for, why not existing code, licence, size (CG-DEP-01)`,
  ];
}

/**
 * Runs every check. `ghApi` is the one network call (the tests replace it); `null` means dry run.
 * Returns { total, problems }.
 */
export async function runChecks({ cwd, base, head, body, number, repo, ghApi, log = console.log }) {
  const files = changedFiles(cwd, base, head);
  const { total, largest } = sizeOf(files);
  const problems = [];
  if (total > FAIL_LIMIT) {
    problems.push(
      `pr-size: ${thousands(total)} counted lines > ${thousands(FAIL_LIMIT)}; cut the change at a task-group boundary (CG-GIT-03)`,
    );
  }
  const text = total > COMMENT_LIMIT ? commentBody(total, largest) : null;
  if (ghApi === null) {
    log(`pr-size: dry run — would ${text === null ? 'remove the comment' : 'post the comment'}`);
  } else {
    try {
      await syncComment({ ghApi, repo, number, body: text, log });
    } catch (error) {
      // A read-only token (a pull request from a fork) must not turn the job red (D9).
      log(`::warning::pr-size: the comment could not be written: ${error.message}`);
    }
  }
  const names = files.map((f) => f.file);
  problems.push(
    ...sectionProblems(body),
    ...securityProblems(names, body),
    ...dependencyProblems(cwd, names, base, head, body),
    ...guardRailProblems(names, body),
  );
  return { total, problems };
}

/** The real call: `gh api`, no shell; the body goes through stdin. */
export function ghApiReal(method, endpoint, body) {
  const args = ['api', '--method', method, endpoint];
  // Every page as one JSON array of pages (`--slurp`), flattened below: no text surgery on the JSON.
  if (method === 'GET') args.push('--paginate', '--slurp');
  if (body) args.push('--input', '-');
  const r = spawnSync('gh', args, {
    input: body ? JSON.stringify(body) : undefined,
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || '').trim());
  if (method !== 'GET') return null;
  return JSON.parse(r.stdout.trim() || '[]').flat();
}

async function main() {
  const { PR_BASE, PR_HEAD, PR_NUMBER, PR_BODY, GITHUB_REPOSITORY } = process.env;
  if (!PR_BASE || !PR_HEAD) {
    console.error('pr-checks: PR_BASE and PR_HEAD are required');
    return 2;
  }
  const dryRun = process.argv.includes('--dry-run');
  const { total, problems } = await runChecks({
    cwd: process.cwd(),
    base: PR_BASE,
    head: PR_HEAD,
    body: PR_BODY ?? '',
    number: PR_NUMBER,
    repo: GITHUB_REPOSITORY,
    ghApi: dryRun ? null : ghApiReal,
  });
  for (const problem of problems) console.error(problem);
  console.log(`pr-checks: ${thousands(total)} counted lines, ${problems.length} problem(s)`);
  return problems.length === 0 ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main();
}
