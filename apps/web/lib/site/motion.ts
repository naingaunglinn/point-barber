// The motion rules of the site (FE-VIS-07 · FE-PERF-08 · FE-A11Y-06 · design D11), in one place so a test pins them:
// only `opacity` and `transform` change; a section moves 16 px → 0 in 300 – 400 ms; the hero is done in 600 ms.
export const MOTION = {
  /** A section's entrance: the distance in px and the time in seconds. */
  reveal: { offset: 16, duration: 0.35 },
  /** The whole hero timeline, in seconds. */
  heroTotal: 0.6,
} as const;

/** `prefers-reduced-motion: reduce` — also true where the browser cannot say (no entrance without a clear yes). */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
