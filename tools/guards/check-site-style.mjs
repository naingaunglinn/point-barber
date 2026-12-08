// The public site's own style rules (add-public-website-pages task 8.4 · FE-VIS-01 · FE-VIS-01a · FE-VIS-01b). Scans
// the source of `apps/web/components/site` and `apps/web/app/site` (tests excluded, comments removed) and fails on
//   - a hex colour, a colour function (`rgb()` …) or a Tailwind palette class — every colour is a token (D-UX-02);
//   - `--decoration` written in code — the orange is used only through the three utilities of packages/ui/tokens.css
//     (`deco-line`, `deco-icon`, `deco-heading`), so one place decides where it is legible;
//   - `deco-heading` on a line without a large type size (at least `text-2xl`, or `text-xl` with `font-bold`):
//     #DC5F00 on #EEEEEE is 3.0:1, enough only for large text (FE-VIS-01b).
// `--root=<dir>` checks another tree.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { rootFromArgs, stripComments, walk } from './lib/source.mjs';

const SCOPES = ['apps/web/components/site', 'apps/web/app/site'];
const TEST = /\.test\.[cm]?[jt]sx?$/;

const HEX = /(?<![\w&])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])/i;
const FUNCTION = /(?<!\[)\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(/i;
const UTILITY =
  '(?:bg|text|border(?:-[xytrblse])?|outline|ring(?:-offset)?|fill|stroke|from|via|to|shadow|accent|caret|divide|placeholder)';
const PALETTE = new RegExp(
  String.raw`(?:^|[\s:!"'\`])${UTILITY}-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950))(?:\/\d+)?(?![\w-])`,
);
const DECORATION = /--decoration(?![\w-])/;
const HEADING = /(?<![\w-])(?:[\w-]+:)*deco-heading(?![\w-])/;
const LARGE = /(?<![\w-])(?:[\w-]+:)*text-(?:[2-9]xl)(?![\w-])/;
const MEDIUM = /(?<![\w-])(?:[\w-]+:)*text-xl(?![\w-])/;
const BOLD = /(?<![\w-])(?:[\w-]+:)*font-(?:bold|extrabold|black)(?![\w-])/;

const CHECKS = [
  { problem: 'hex colour', test: (line) => HEX.test(line) },
  { problem: 'colour function', test: (line) => FUNCTION.test(line) },
  { problem: 'Tailwind palette class', test: (line) => PALETTE.test(line) },
  {
    problem: '--decoration written in code (use deco-line, deco-icon or deco-heading)',
    test: (line) => DECORATION.test(line),
  },
  {
    problem: 'deco-heading without a large type size (text-2xl or text-xl font-bold)',
    test: (line) =>
      HEADING.test(line) && !(LARGE.test(line) || (MEDIUM.test(line) && BOLD.test(line))),
  },
];

/** Every finding: { path, line, problem }. */
export function findSiteStyle(root) {
  const found = [];
  const files = walk(root, { scopes: SCOPES, extensions: ['.ts', '.tsx', '.css'] }).filter(
    (path) => !TEST.test(path),
  );
  for (const path of files) {
    stripComments(readFileSync(join(root, path), 'utf8'))
      .split('\n')
      .forEach((line, index) => {
        for (const check of CHECKS) {
          if (check.test(line)) found.push({ path, line: index + 1, problem: check.problem });
        }
      });
  }
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const found = findSiteStyle(rootFromArgs(import.meta.url));
  for (const { path, line, problem } of found) {
    console.error(`check-site-style: ${path}:${line} — ${problem} (FE-VIS-01 · FE-VIS-01b)`);
  }
  if (found.length === 0) {
    console.log(
      'check-site-style: ok — no raw colour and no stray --decoration in the site components and routes',
    );
  }
  process.exit(found.length === 0 ? 0 : 1);
}
