// A tracked file above 1 MB needs an allowlist entry (CG-SEC-11 · add-ci-guards D10). Exceptions: a
// font, a file under design-reference/, a file under db/source/. In a git checkout only the tracked
// files are read (a gitignored build output is not a file that goes into the repository); a tree
// without `.git` is walked. The allowlist is tools/guards/file-size-allowlist.json, an array of
// { path, pr, reason }. Checks the repository it lives in; `--root=<dir>` checks another tree.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { report, rootFromArgs, walk } from './lib/source.mjs';

const CG = 'CG-SEC-11';
const LIMIT = 1_048_576;
const ALLOWLIST = 'tools/guards/file-size-allowlist.json';
const FONT = /\.(?:woff2?|ttf|otf)$/i;

function isExempt(path) {
  return FONT.test(path) || path.startsWith('design-reference/') || path.startsWith('db/source/');
}

/** The repository paths: `git ls-files` in a git checkout, a walk otherwise. */
function filePaths(root) {
  if (existsSync(join(root, '.git'))) {
    const out = execFileSync('git', ['-C', root, 'ls-files', '-z'], {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
    return out.split('\0').filter(Boolean);
  }
  return walk(root, { scopes: ['.'], extensions: [''], fixtures: true });
}

/** `{ listed: Set of paths, hits }` from the allowlist file; a missing file is an empty list. */
function readAllowlist(root) {
  const listed = new Set();
  const hits = [];
  const fail = (message) => hits.push({ path: ALLOWLIST, message, cg: CG });
  const file = join(root, ALLOWLIST);
  if (!existsSync(file)) return { listed, hits };
  let entries;
  try {
    entries = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    entries = null;
  }
  const notAnArray = `${ALLOWLIST} is not a JSON array of { path, pr, reason }`;
  if (!Array.isArray(entries)) {
    fail(notAnArray);
    return { listed, hits };
  }
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object' || typeof entry.path !== 'string') {
      fail(notAnArray);
    } else if (
      !Number.isInteger(entry.pr) ||
      entry.pr <= 0 ||
      typeof entry.reason !== 'string' ||
      entry.reason.trim() === ''
    ) {
      fail(`allowlist entry "${entry.path}" has no PR number or no reason; name both`);
    } else {
      listed.add(entry.path);
    }
  }
  return { listed, hits };
}

/** The hits `{ path, message, cg }` of the tree under `root`. */
export function findLargeFiles(root) {
  const { listed, hits } = readAllowlist(root);
  for (const path of filePaths(root)) {
    if (isExempt(path) || listed.has(path)) continue;
    let size;
    try {
      size = statSync(join(root, path)).size;
    } catch (error) {
      if (error.code === 'ENOENT') continue; // tracked but not on disk
      throw error;
    }
    if (size > LIMIT) {
      hits.push({
        path,
        message: `${size.toLocaleString('en-US')} bytes is above the 1 MB limit (1,048,576 bytes) and is not a font, a design-reference image or a db/source/ file; add it to ${ALLOWLIST} with the PR number and a reason`,
        cg: CG,
      });
    }
  }
  return hits;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(
    report('check-file-size', findLargeFiles(rootFromArgs(import.meta.url)), 'no file above 1 MB'),
  );
}
