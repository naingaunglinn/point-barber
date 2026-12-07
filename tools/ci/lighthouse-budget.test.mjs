import { describe, expect, it } from 'vitest';

import {
  BUDGET,
  gzipBytes,
  median,
  metricsOf,
  problemsOf,
  scriptsOf,
} from './lighthouse-budget.mjs';

// add-public-website-pages task 8.3 — spec "Pages meet the performance budgets …" (FE-PERF-01 · FE-QA-05):
// LCP ≤ 2.5 s, CLS ≤ 0.1, first-load JavaScript ≤ 190 KB gzip (owner: 180 KB on 03/Dec/2026, 190 KB on 07/Dec/2026, re-based from 90 KB) before the animation libraries.
describe('scriptsOf — the first-load scripts a document names', () => {
  it('reads script sources and script preloads, once each, and no inline script', () => {
    const html = [
      '<link rel="preload" as="script" href="/_next/static/a.js">',
      '<link rel="modulepreload" href="/_next/static/b.js">',
      '<link rel="stylesheet" href="/_next/static/c.css">',
      '<script src="/_next/static/a.js" async></script>',
      "<script src='/_next/static/d.js'></script>",
      '<script src="/_next/static/poly.js" noModule=""></script>',
      '<script nomodule src="/_next/static/poly2.js"></script>',
      '<script>self.__next_f=[]</script>',
      '<script type="application/ld+json">{"@type":"HairSalon"}</script>',
    ].join('\n');
    expect(scriptsOf(html)).toEqual([
      '/_next/static/a.js',
      '/_next/static/b.js',
      '/_next/static/d.js',
    ]);
  });
});

describe('problemsOf', () => {
  const ok = { lcpMs: 2100, cls: 0.02, firstLoadGzipBytes: 170 * 1024 };
  it('passes a page inside every budget, edges included', () => {
    expect(problemsOf(ok)).toEqual([]);
    expect(
      problemsOf({
        lcpMs: BUDGET.lcpMs,
        cls: BUDGET.cls,
        firstLoadGzipBytes: BUDGET.firstLoadGzipBytes,
      }),
    ).toEqual([]);
  });
  it('Scenario: The budget check — a home page of 195 KB gzip fails the job', () => {
    expect(problemsOf({ ...ok, firstLoadGzipBytes: 195 * 1024 })).toEqual([
      'first-load JavaScript 195.0 KB gzip > 190 KB',
    ]);
  });
  it('fails LCP above 2.5 s and CLS above 0.1', () => {
    expect(problemsOf({ ...ok, lcpMs: 2501 })).toEqual(['LCP 2501 ms > 2500 ms']);
    expect(problemsOf({ ...ok, cls: 0.11 })).toEqual(['CLS 0.110 > 0.1']);
  });
});

describe('the numbers', () => {
  it('median of an odd and an even number of runs', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
  it('gzip size is of the bytes, not of what the server sent', () => {
    const bytes = Buffer.from('a'.repeat(10_000));
    expect(gzipBytes(bytes)).toBeLessThan(200);
  });
  it('reads LCP and CLS from a report and names a failed run', () => {
    const report = {
      audits: {
        'largest-contentful-paint': { numericValue: 1800 },
        'cumulative-layout-shift': { numericValue: 0.01 },
      },
    };
    expect(metricsOf(report)).toEqual({ lcpMs: 1800, cls: 0.01 });
    expect(() => metricsOf({ audits: {}, runtimeError: { message: 'NO_FCP' } })).toThrow('NO_FCP');
  });
});
