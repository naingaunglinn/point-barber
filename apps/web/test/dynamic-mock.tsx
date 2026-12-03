import { type ComponentType, Suspense, createElement, lazy } from 'react';

// `next/dynamic` for component tests: the loader runs through React.lazy under a Suspense boundary, so a
// screen that loads a part after the page is interactive (add-attendance-clock design D9) shows it as soon as
// the import settles. Use: `vi.mock('next/dynamic', async () => ({ default: (await import('…/test/dynamic-mock')).dynamicForTests }))`.
export function dynamicForTests<P extends object>(
  loader: () => Promise<ComponentType<P>>,
): ComponentType<P> {
  const Lazy = lazy(async () => ({ default: await loader() }));
  return function Loaded(props: P) {
    return createElement(Suspense, { fallback: null }, createElement(Lazy, props as never));
  };
}
