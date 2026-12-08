// The fonts each root layout preloads: only the ones used above the fold in the current language
// (FE-PERF-06 · design D3). The URLs are the `src` of the @font-face rules in tokens.css; the web
// app serves packages/ui/fonts at /fonts/.

export type Tree = 'staff' | 'site';
export type Locale = 'my' | 'en';

export interface FontPreload {
  readonly href: string;
  readonly type: 'font/woff2';
}

const PYIDAUNGSU = ['/fonts/pyidaungsu-regular.woff2', '/fonts/pyidaungsu-bold.woff2'] as const;

// `site` / `my`: the digit fonts too (FE-PERF-06 amended by the owner, 07/Dec/2026). The digits, "AM / PM" and the dash of
// a Myanmar page are Latin glyphs; without these two files they paint in a fallback, swap in after the first paint and
// move the largest text of the branch page late (LCP).
const PRELOADS: Readonly<Record<Tree, Readonly<Record<Locale, readonly string[]>>>> = {
  staff: { en: ['/fonts/manrope-latin.woff2', '/fonts/inter-latin.woff2'], my: PYIDAUNGSU },
  site: {
    // `en` also preloads the two files its first screen needs and that the stylesheet would only reveal later: the
    // Pyidaungsu Bold of the "မြန်မာ" link of the language switch (a Myanmar word on every English page) and Inter, the
    // digits of the first branch card's hours. Fetched late they sit in the document → CSS → font chain and put the
    // Lighthouse LCP of `/en` at 2.9 – 3.0 s (budget 2.5 s) in two of three runs, against 0.9 s.
    en: [
      '/fonts/archivo-black-latin.woff2',
      '/fonts/roboto-latin.woff2',
      '/fonts/pyidaungsu-bold.woff2',
      '/fonts/inter-latin.woff2',
    ],
    my: [...PYIDAUNGSU, '/fonts/inter-latin.woff2', '/fonts/roboto-latin.woff2'],
  },
};

/** The `<link rel="preload" as="font">` entries of a tree in a language. */
export function fontPreloads(tree: Tree, locale: Locale): readonly FontPreload[] {
  return PRELOADS[tree][locale].map((href) => ({ href, type: 'font/woff2' }));
}
