// The budgets of the public site (add-public-website-pages design D14 · FE-PERF-01 · FE-QA-05): from the Lighthouse
// reports of one page (mobile profile, a few runs) and the page's own HTML,
//   - LCP     ≤ 2.5 s   (median of the runs),
//   - CLS     ≤ 0.1     (median of the runs),
//   - first-load JavaScript ≤ 90 KB gzip — the scripts the document itself names (`<script src>` and the script
//     preloads), which is what a visitor downloads before anything runs. The animation chunks are `next/dynamic`
//     imports that load after hydration, so they are not in the document and are not counted ("before the animation
//     libraries"). The size is the gzip size of each file's bytes, level 9, whatever the server sent.
// Usage: node tools/ci/lighthouse-budget.mjs [--report-js] <page url> <report.json>...   (the page is fetched with the
// certificate check off — the stack's local CA, like Lighthouse's own run.)
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export const BUDGET = { lcpMs: 2500, cls: 0.1, firstLoadGzipBytes: 90 * 1024 };

/** The script addresses a document names: `<script src>` and `<link rel="preload|modulepreload" as="script">`. */
export function scriptsOf(html) {
  const found = new Set();
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) ?? []) {
    const attribute = (name) =>
      new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
    const value = (match) => match?.[1] ?? match?.[2] ?? match?.[3];
    if (/^<script/i.test(tag)) {
      const src = value(attribute('src'));
      if (src !== undefined) found.add(src);
    } else {
      const rel = value(attribute('rel')) ?? '';
      const as = value(attribute('as')) ?? '';
      const href = value(attribute('href'));
      if (
        href !== undefined &&
        (/modulepreload/i.test(rel) || (/preload/i.test(rel) && /script/i.test(as)))
      ) {
        found.add(href);
      }
    }
  }
  return [...found];
}

export const gzipBytes = (bytes) => gzipSync(bytes, { level: 9 }).length;

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The problems of one page: [] when it is inside every budget. `reportJs` turns the first-load JavaScript check into
 * a report only (a departure of B5 — FE-PERF-01: 680 KB measured against 90 KB; the barrel-trim part turns it on).
 */
export function problemsOf({ lcpMs, cls, firstLoadGzipBytes }, { reportJs = false } = {}) {
  const problems = [];
  if (lcpMs > BUDGET.lcpMs) problems.push(`LCP ${Math.round(lcpMs)} ms > ${BUDGET.lcpMs} ms`);
  if (cls > BUDGET.cls) problems.push(`CLS ${cls.toFixed(3)} > ${BUDGET.cls}`);
  if (!reportJs && firstLoadGzipBytes > BUDGET.firstLoadGzipBytes) {
    problems.push(
      `first-load JavaScript ${(firstLoadGzipBytes / 1024).toFixed(1)} KB gzip > ${BUDGET.firstLoadGzipBytes / 1024} KB`,
    );
  }
  return problems;
}

/** The metrics of a Lighthouse report (JSON of `--output=json`). */
export function metricsOf(report) {
  const value = (id) => report.audits?.[id]?.numericValue;
  const lcpMs = value('largest-contentful-paint');
  const cls = value('cumulative-layout-shift');
  if (typeof lcpMs !== 'number' || typeof cls !== 'number') {
    throw new Error(
      `the report has no LCP or CLS (${report.runtimeError?.message ?? 'no runtime error given'})`,
    );
  }
  return { lcpMs, cls };
}

async function firstLoadGzipBytes(pageUrl) {
  const page = await fetch(pageUrl, { headers: { 'accept-encoding': 'identity' } });
  const html = await page.text();
  let total = 0;
  for (const src of scriptsOf(html)) {
    const response = await fetch(new URL(src, pageUrl), {
      headers: { 'accept-encoding': 'identity' },
    });
    if (!response.ok) throw new Error(`${src} answered ${response.status}`);
    total += gzipBytes(Buffer.from(await response.arrayBuffer()));
  }
  return total;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const reportJs = args.includes('--report-js'); // the first-load size is printed, not enforced
  const [pageUrl, ...reports] = args.filter((arg) => arg !== '--report-js');
  if (pageUrl === undefined || reports.length === 0) {
    console.error('usage: lighthouse-budget.mjs <page url> <report.json>...');
    process.exit(2);
  }
  const runs = reports.map((path) => metricsOf(JSON.parse(readFileSync(path, 'utf8'))));
  const metrics = {
    lcpMs: median(runs.map((run) => run.lcpMs)),
    cls: median(runs.map((run) => run.cls)),
    firstLoadGzipBytes: await firstLoadGzipBytes(pageUrl),
  };
  const problems = problemsOf(metrics, { reportJs });
  console.log(
    `${pageUrl}: LCP ${Math.round(metrics.lcpMs)} ms · CLS ${metrics.cls.toFixed(3)} · first-load JS ${(metrics.firstLoadGzipBytes / 1024).toFixed(1)} KB gzip (${runs.length} runs)`,
  );
  for (const problem of problems)
    console.error(`lighthouse-budget: ${pageUrl} — ${problem} (FE-PERF-01)`);
  process.exit(problems.length === 0 ? 0 : 1);
}
